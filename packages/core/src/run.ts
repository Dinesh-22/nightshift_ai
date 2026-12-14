import {
  checkedAdd,
  deadlineFrom,
  isUnsignedInteger,
  isUtcMs,
} from "./values.js";

export interface Task {
  readonly id: string;
  readonly projectId: string;
  readonly operation: string;
  readonly priority: number;
  readonly dependsOn: readonly string[];
  readonly requiredChecks: readonly string[];
}

export interface RunPolicy {
  readonly revision: number;
  readonly runTimeoutMs: number;
  readonly attemptTimeoutMs: number;
  readonly maxAttempts: number;
}

export type RunState =
  | "queued"
  | "running"
  | "verifying"
  | "paused"
  | "blocked"
  | "canceled"
  | "timed_out"
  | "failed"
  | "succeeded";

export type BlockReason =
  "POLICY_DENIED" | "DEPENDENCY_FAILED" | "EXECUTION_UNCERTAIN";
export type RunReason =
  | BlockReason
  | "STOP_REQUESTED"
  | "DEADLINE_EXCEEDED"
  | "CHECK_FAILED"
  | "EXECUTION_FAILED";

export interface Attempt {
  readonly id: string;
  readonly ordinal: number;
  readonly fence: number;
  readonly deadlineMs: number;
  readonly candidateDigest: string | null;
}

export interface Run {
  readonly id: string;
  readonly taskId: string;
  readonly version: number;
  readonly state: RunState;
  readonly policy: RunPolicy;
  readonly requiredChecks: readonly string[];
  readonly attemptCount: number;
  readonly greatestFence: number;
  readonly attempt: Attempt | null;
  readonly stopIntentMs: number | null;
  readonly pauseRequested: boolean;
  readonly submittedAtMs: number;
  readonly updatedAtMs: number;
  readonly deadlineMs: number | null;
  readonly finishedAtMs: number | null;
  readonly reason: RunReason | null;
}

type TransitionError =
  | "INVALID_INPUT"
  | "STALE_VERSION"
  | "STALE_FENCE"
  | "INVALID_TRANSITION"
  | "DEADLINE_EXCEEDED"
  | "ATTEMPTS_EXHAUSTED"
  | "EXECUTION_UNCERTAIN"
  | "VERIFICATION_REQUIRED";

export type RunResult =
  | { readonly ok: true; readonly run: Run }
  | { readonly ok: false; readonly code: TransitionError };

export interface CheckEvidence {
  readonly checkId: string;
  readonly candidateDigest: string;
  readonly outcome: "passed" | "failed" | "unrun";
}

type RunEvent =
  | { type: "claim"; attemptId: string; fence: number }
  | { type: "pause" }
  | { type: "stop" }
  | { type: "resume"; previousWorkResolved: boolean; policyRevision: number }
  | { type: "block"; reason: Exclude<BlockReason, "EXECUTION_UNCERTAIN"> }
  | { type: "expire" }
  | { type: "provider_finished"; fence: number; candidateDigest: string }
  | {
      type: "verified";
      fence: number;
      checks: readonly CheckEvidence[];
      acceptanceMet: boolean;
      usageResolved: boolean;
    }
  | {
      type: "failed";
      fence: number;
      reason: "CHECK_FAILED" | "EXECUTION_FAILED";
      checks?: readonly CheckEvidence[];
      retry: boolean;
      previousWorkResolved: boolean;
    }
  | { type: "terminated"; fence: number; confirmedEmpty: boolean }
  | { type: "interrupted"; previousFence: number; recoveryFence: number };

export type Transition = RunEvent & {
  readonly nowMs: number;
  readonly expectedVersion: number;
};

export function newRun(
  id: string,
  task: Task,
  policy: RunPolicy,
  nowMs: number,
): RunResult {
  if (
    !id ||
    !task.id ||
    !isUnsignedInteger(policy.revision) ||
    policy.revision < 1 ||
    !isUtcMs(nowMs) ||
    deadlineFrom(nowMs, policy.runTimeoutMs) === null ||
    deadlineFrom(nowMs, policy.attemptTimeoutMs) === null ||
    !isUnsignedInteger(policy.maxAttempts) ||
    policy.maxAttempts < 1 ||
    policy.maxAttempts > 3 ||
    task.requiredChecks.length === 0 ||
    new Set(task.requiredChecks).size !== task.requiredChecks.length
  )
    return reject("INVALID_INPUT");

  return {
    ok: true,
    run: {
      id,
      taskId: task.id,
      version: 1,
      state: "queued",
      policy: { ...policy },
      requiredChecks: [...task.requiredChecks],
      attemptCount: 0,
      greatestFence: 0,
      attempt: null,
      stopIntentMs: null,
      pauseRequested: false,
      submittedAtMs: nowMs,
      updatedAtMs: nowMs,
      deadlineMs: null,
      finishedAtMs: null,
      reason: null,
    },
  };
}

function reject(code: TransitionError): RunResult {
  return { ok: false, code };
}

function isActive(run: Run): boolean {
  return run.state === "running" || run.state === "verifying";
}

function stopOutcome(run: Run, nowMs: number): "timed_out" | "canceled" | null {
  const deadline = run.attempt?.deadlineMs ?? run.deadlineMs;
  if (
    deadline !== null &&
    nowMs >= deadline &&
    (run.stopIntentMs === null || deadline <= run.stopIntentMs)
  )
    return "timed_out";
  return run.stopIntentMs === null ? null : "canceled";
}

export function applyTransition(run: Run, event: Transition): RunResult {
  if (run.version !== event.expectedVersion) return reject("STALE_VERSION");
  const version = checkedAdd(run.version, 1);
  if (
    version === null ||
    !isUtcMs(event.nowMs) ||
    event.nowMs < run.updatedAtMs
  ) {
    return reject("INVALID_INPUT");
  }
  const now = event.nowMs;
  const update = (changes: Partial<Run>): RunResult => ({
    ok: true,
    run: { ...run, ...changes, version, updatedAtMs: now },
  });
  const finish = (
    state: "failed" | "succeeded" | "canceled" | "timed_out",
    reason: RunReason | null,
  ) =>
    update({
      state,
      reason,
      finishedAtMs: now,
      attempt: null,
      pauseRequested: false,
    });
  const blocked = () =>
    update({ state: "blocked", reason: "EXECUTION_UNCERTAIN" });
  const finishStopped = (outcome: "canceled" | "timed_out") =>
    finish(
      outcome,
      outcome === "canceled" ? "STOP_REQUESTED" : "DEADLINE_EXCEEDED",
    );

  if (run.finishedAtMs !== null) return reject("INVALID_TRANSITION");
  if (
    "fence" in event &&
    event.type !== "claim" &&
    (!isActive(run) || event.fence !== run.attempt?.fence)
  )
    return reject("STALE_FENCE");

  switch (event.type) {
    case "claim": {
      if (run.state !== "queued") return reject("INVALID_TRANSITION");
      if (
        !event.attemptId ||
        !isUnsignedInteger(event.fence) ||
        event.fence <= run.greatestFence
      ) {
        return reject("STALE_FENCE");
      }
      if (run.attemptCount >= run.policy.maxAttempts)
        return reject("ATTEMPTS_EXHAUSTED");
      const deadlineMs =
        run.deadlineMs ?? deadlineFrom(now, run.policy.runTimeoutMs);
      const attemptDeadline = deadlineFrom(now, run.policy.attemptTimeoutMs);
      if (deadlineMs === null || attemptDeadline === null)
        return reject("INVALID_INPUT");
      if (deadlineMs <= now) return reject("DEADLINE_EXCEEDED");
      const ordinal = run.attemptCount + 1;
      return update({
        state: "running",
        deadlineMs,
        reason: null,
        attemptCount: ordinal,
        greatestFence: event.fence,
        attempt: {
          id: event.attemptId,
          ordinal,
          fence: event.fence,
          deadlineMs: Math.min(deadlineMs, attemptDeadline),
          candidateDigest: null,
        },
      });
    }
    case "pause":
      if (run.state === "queued") return update({ state: "paused" });
      if (
        isActive(run) &&
        !run.pauseRequested &&
        stopOutcome(run, now) === null
      ) {
        return update({ pauseRequested: true });
      }
      return reject("INVALID_TRANSITION");
    case "stop": {
      if (run.state === "blocked" && run.reason === "EXECUTION_UNCERTAIN")
        return reject("EXECUTION_UNCERTAIN");
      if (run.stopIntentMs !== null) return reject("INVALID_TRANSITION");
      if (isActive(run)) return update({ stopIntentMs: now });
      return finishStopped(stopOutcome(run, now) ?? "canceled");
    }
    case "resume":
      if (run.state !== "paused" && run.state !== "blocked")
        return reject("INVALID_TRANSITION");
      if (run.reason === "DEPENDENCY_FAILED")
        return reject("INVALID_TRANSITION");
      if (!event.previousWorkResolved) return reject("EXECUTION_UNCERTAIN");
      if (event.policyRevision !== run.policy.revision)
        return reject("STALE_VERSION");
      if (run.stopIntentMs !== null)
        return finishStopped(stopOutcome(run, now) ?? "canceled");
      if (run.deadlineMs !== null && now >= run.deadlineMs)
        return finishStopped("timed_out");
      if (run.attemptCount >= run.policy.maxAttempts)
        return reject("ATTEMPTS_EXHAUSTED");
      return update({
        state: "queued",
        attempt: null,
        pauseRequested: false,
        reason: null,
      });
    case "block":
      if (run.state !== "queued") return reject("INVALID_TRANSITION");
      return update({ state: "blocked", reason: event.reason });
    case "expire":
      if (
        (run.state !== "queued" && run.state !== "paused") ||
        stopOutcome(run, now) !== "timed_out"
      ) {
        return reject("INVALID_TRANSITION");
      }
      return finishStopped("timed_out");
    case "provider_finished": {
      if (
        run.state !== "running" ||
        run.attempt === null ||
        !event.candidateDigest ||
        stopOutcome(run, now)
      ) {
        return reject("INVALID_TRANSITION");
      }
      return update({
        state: "verifying",
        attempt: { ...run.attempt, candidateDigest: event.candidateDigest },
      });
    }
    case "verified": {
      const candidate = run.attempt?.candidateDigest;
      if (run.state !== "verifying" || !candidate || stopOutcome(run, now))
        return reject("INVALID_TRANSITION");
      if (!event.usageResolved) return blocked();
      const checks = new Map(
        event.checks.map((check) => [check.checkId, check]),
      );
      const valid =
        checks.size === event.checks.length &&
        checks.size === run.requiredChecks.length &&
        run.requiredChecks.every((id) => {
          const check = checks.get(id);
          return (
            check?.outcome === "passed" && check.candidateDigest === candidate
          );
        });
      return valid && event.acceptanceMet
        ? finish("succeeded", null)
        : reject("VERIFICATION_REQUIRED");
    }
    case "failed": {
      if (!event.previousWorkResolved) return blocked();
      const stopped = stopOutcome(run, now);
      if (stopped) return finishStopped(stopped);
      if (
        event.checks &&
        (event.reason !== "CHECK_FAILED" ||
          run.state !== "verifying" ||
          !run.attempt?.candidateDigest ||
          !event.checks.some((check) => check.outcome === "failed") ||
          new Set(event.checks.map((check) => check.checkId)).size !==
            event.checks.length ||
          event.checks.some(
            (check) =>
              !run.requiredChecks.includes(check.checkId) ||
              check.candidateDigest !== run.attempt?.candidateDigest,
          ))
      )
        return reject("VERIFICATION_REQUIRED");
      if (event.retry && run.attemptCount < run.policy.maxAttempts) {
        return update({
          state: run.pauseRequested ? "paused" : "queued",
          pauseRequested: false,
          attempt: null,
          reason: event.reason,
        });
      }
      return finish("failed", event.reason);
    }
    case "terminated": {
      if (!event.confirmedEmpty) return blocked();
      const stopped = stopOutcome(run, now);
      return stopped ? finishStopped(stopped) : reject("INVALID_TRANSITION");
    }
    case "interrupted":
      if (
        !isActive(run) ||
        event.previousFence !== run.attempt?.fence ||
        !isUnsignedInteger(event.recoveryFence) ||
        event.recoveryFence <= run.greatestFence
      ) {
        return reject("STALE_FENCE");
      }
      return update({
        state: "blocked",
        reason: "EXECUTION_UNCERTAIN",
        greatestFence: event.recoveryFence,
      });
  }
}
