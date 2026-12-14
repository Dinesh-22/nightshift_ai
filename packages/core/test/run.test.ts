import { describe, expect, it } from "vitest";
import {
  applyTransition,
  checkedAdd,
  deadlineFrom,
  MAX_UTC_MS,
  newRun,
  type Run,
  type RunPolicy,
  type RunResult,
  type Task,
  type Transition,
} from "../src/index.js";

const task: Task = {
  id: "sum-fix",
  projectId: "demo",
  operation: "fixture.fix-sum",
  priority: 50,
  dependsOn: [],
  requiredChecks: ["regression"],
};
const policy: RunPolicy = {
  revision: 1,
  maxAttempts: 2,
  runTimeoutMs: 100,
  attemptTimeoutMs: 40,
};

function success(result: RunResult): Run {
  if (!result.ok) throw new Error(result.code);
  return result.run;
}

type EventWithoutVersion<E = Transition> = E extends Transition
  ? Omit<E, "expectedVersion">
  : never;

function event(run: Run, step: EventWithoutVersion): RunResult {
  return applyTransition(run, { ...step, expectedVersion: run.version });
}

function queued(): Run {
  return success(newRun("run-1", task, policy, 100));
}

function claim(run = queued(), nowMs = 110, fence = 1): Run {
  return success(
    event(run, { type: "claim", attemptId: `attempt-${fence}`, fence, nowMs }),
  );
}

function verifying(run = claim()): Run {
  return success(
    event(run, {
      type: "provider_finished",
      fence: 1,
      nowMs: 120,
      candidateDigest: "digest",
    }),
  );
}

const passed = {
  type: "verified",
  acceptanceMet: true,
  usageResolved: true,
  fence: 1,
  nowMs: 125,
  checks: [
    { checkId: "regression", candidateDigest: "digest", outcome: "passed" },
  ],
} as const;

const failed = {
  type: "failed",
  reason: "CHECK_FAILED",
  retry: true,
  previousWorkResolved: true,
  fence: 1,
  nowMs: 130,
} as const;

describe("run lifecycle", () => {
  it("copies the approved policy and matches independent checks to the frozen candidate", () => {
    const run = verifying();
    expect(run).toMatchObject({
      state: "verifying",
      deadlineMs: 210,
      attempt: { deadlineMs: 150 },
    });
    expect(event(run, { ...passed, checks: [] })).toEqual({
      ok: false,
      code: "VERIFICATION_REQUIRED",
    });
    expect(
      event(run, {
        ...passed,
        checks: [{ ...passed.checks[0], candidateDigest: "other" }],
      }),
    ).toEqual({ ok: false, code: "VERIFICATION_REQUIRED" });
    expect(
      event(run, {
        ...passed,
        checks: [{ ...passed.checks[0], outcome: "failed" }],
      }),
    ).toEqual({ ok: false, code: "VERIFICATION_REQUIRED" });
    expect(event(run, { ...passed, acceptanceMet: false })).toEqual({
      ok: false,
      code: "VERIFICATION_REQUIRED",
    });
    const done = success(event(run, passed));
    expect(done).toMatchObject({
      state: "succeeded",
      finishedAtMs: 125,
      attempt: null,
    });
    expect(event(done, { type: "stop", nowMs: 126 })).toEqual({
      ok: false,
      code: "INVALID_TRANSITION",
    });
  });

  it("accepts failed check evidence only for an approved check on the frozen candidate", () => {
    const run = verifying();
    const check = { ...passed.checks[0], outcome: "failed" } as const;
    const failure = { ...failed, retry: false };
    for (const invalid of [
      [],
      [check, check],
      [{ ...check, checkId: "unapproved" }],
      [{ ...check, candidateDigest: "other" }],
    ]) {
      expect(event(run, { ...failure, checks: invalid })).toEqual({
        ok: false,
        code: "VERIFICATION_REQUIRED",
      });
    }
    expect(success(event(run, { ...failure, checks: [check] }))).toMatchObject({
      state: "failed",
      reason: "CHECK_FAILED",
    });
  });

  it.each([
    [149, 150, "canceled"],
    [150, 150, "timed_out"],
    [151, 155, "timed_out"],
  ])("serializes stop at %d and cleanup at %d", (at, clean, outcome) => {
    const stopped = success(event(verifying(), { type: "stop", nowMs: at }));
    expect(stopped.state).toBe("verifying");
    expect(event(stopped, { ...passed, nowMs: clean })).toEqual({
      ok: false,
      code: "INVALID_TRANSITION",
    });
    const result = success(
      event(stopped, {
        type: "terminated",
        fence: 1,
        confirmedEmpty: true,
        nowMs: clean,
      }),
    );
    expect(result.state).toBe(outcome);
  });

  it("keeps attempted cancellation unconfirmed without containment evidence", () => {
    const stopped = success(event(claim(), { type: "stop", nowMs: 120 }));
    const blocked = success(
      event(stopped, {
        type: "terminated",
        fence: 1,
        confirmedEmpty: false,
        nowMs: 121,
      }),
    );
    expect(blocked).toMatchObject({
      state: "blocked",
      reason: "EXECUTION_UNCERTAIN",
    });
    expect(event(blocked, { type: "stop", nowMs: 125 })).toEqual({
      ok: false,
      code: "EXECUTION_UNCERTAIN",
    });
    const resolved = success(
      event(blocked, {
        type: "resume",
        previousWorkResolved: true,
        policyRevision: 1,
        nowMs: 130,
      }),
    );
    expect(resolved.state).toBe("canceled");
  });

  it("drains on pause, preserves deadline across resume and bounds retry", () => {
    const pausedIntent = success(event(claim(), { type: "pause", nowMs: 120 }));
    expect(pausedIntent).toMatchObject({
      state: "running",
      pauseRequested: true,
    });
    const paused = success(event(pausedIntent, failed));
    expect(paused).toMatchObject({ state: "paused", attemptCount: 1 });
    const retry = success(
      event(paused, {
        type: "resume",
        previousWorkResolved: true,
        policyRevision: 1,
        nowMs: 190,
      }),
    );
    const nextAttempt = claim(retry, 195, 2);
    expect(nextAttempt).toMatchObject({
      attemptCount: 2,
      deadlineMs: 210,
      attempt: { deadlineMs: 210 },
    });
    expect(
      success(event(nextAttempt, { ...failed, fence: 2, nowMs: 200 })).state,
    ).toBe("failed");
    expect(success(event(paused, { type: "expire", nowMs: 210 })).state).toBe(
      "timed_out",
    );
  });

  it("allows pause before claim and preserves a successful result while draining", () => {
    expect(success(event(queued(), { type: "pause", nowMs: 105 })).state).toBe(
      "paused",
    );
    const draining = success(event(verifying(), { type: "pause", nowMs: 122 }));
    expect(success(event(draining, passed))).toMatchObject({
      state: "succeeded",
      pauseRequested: false,
    });
  });

  it("fences stale updates and quarantines an interrupted dispatch", () => {
    const run = claim();
    expect(applyTransition(run, { ...failed, expectedVersion: 1 })).toEqual({
      ok: false,
      code: "STALE_VERSION",
    });
    expect(event(run, { ...failed, fence: 9 })).toEqual({
      ok: false,
      code: "STALE_FENCE",
    });
    expect(
      event(run, {
        type: "interrupted",
        previousFence: 1,
        recoveryFence: 1,
        nowMs: 125,
      }),
    ).toEqual({ ok: false, code: "STALE_FENCE" });
    const quarantined = success(
      event(run, {
        type: "interrupted",
        previousFence: 1,
        recoveryFence: 2,
        nowMs: 125,
      }),
    );
    expect(quarantined).toMatchObject({
      state: "blocked",
      reason: "EXECUTION_UNCERTAIN",
      greatestFence: 2,
    });
    expect(
      event(quarantined, {
        type: "claim",
        attemptId: "retry",
        fence: 3,
        nowMs: 126,
      }),
    ).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    const resume = {
      type: "resume",
      previousWorkResolved: true,
      policyRevision: 1,
      nowMs: 128,
    } as const;
    expect(
      event(quarantined, { ...resume, previousWorkResolved: false }),
    ).toEqual({ ok: false, code: "EXECUTION_UNCERTAIN" });
    expect(event(quarantined, { ...resume, policyRevision: 2 })).toEqual({
      ok: false,
      code: "STALE_VERSION",
    });
    const resolved = success(event(quarantined, resume));
    expect(
      event(resolved, {
        type: "claim",
        attemptId: "retry",
        fence: 2,
        nowMs: 130,
      }),
    ).toEqual({ ok: false, code: "STALE_FENCE" });
    expect(claim(resolved, 130, 3).state).toBe("running");
  });

  it("blocks on unknown strict settlement or unresolved failure", () => {
    expect(
      success(event(verifying(), { ...passed, usageResolved: false })).reason,
    ).toBe("EXECUTION_UNCERTAIN");
    expect(
      success(event(claim(), { ...failed, previousWorkResolved: false })).state,
    ).toBe("blocked");
  });

  it("blocks a hard dependency failure and cancels a run before any claim", () => {
    const blocked = success(
      event(queued(), {
        type: "block",
        reason: "DEPENDENCY_FAILED",
        nowMs: 105,
      }),
    );
    expect(
      event(blocked, {
        type: "resume",
        previousWorkResolved: true,
        policyRevision: 1,
        nowMs: 110,
      }),
    ).toEqual({ ok: false, code: "INVALID_TRANSITION" });
    expect(
      success(event(queued(), { type: "stop", nowMs: 105 })),
    ).toMatchObject({
      state: "canceled",
      attemptCount: 0,
      attempt: null,
    });
  });

  it("rejects an invalid policy or backward clock", () => {
    expect(newRun("id", task, { ...policy, maxAttempts: 4 }, 100)).toEqual({
      ok: false,
      code: "INVALID_INPUT",
    });
    expect(event(queued(), { type: "pause", nowMs: 99 })).toEqual({
      ok: false,
      code: "INVALID_INPUT",
    });
  });
});

describe("integer bounds", () => {
  it.each([
    [0, 4, 4],
    [-1, 0, null],
    [1, 0.5, null],
    [Number.MAX_SAFE_INTEGER, 1, null],
    [Number.POSITIVE_INFINITY, 1, null],
  ])("adds %d and %d safely", (left, right, sum) => {
    expect(checkedAdd(left, right)).toBe(sum);
  });

  it("rejects deadlines beyond representable UTC time", () => {
    expect(deadlineFrom(MAX_UTC_MS, 1)).toBeNull();
    expect(deadlineFrom(0, 0)).toBeNull();
    expect(deadlineFrom(0, 1)).toBe(1);
  });
});
