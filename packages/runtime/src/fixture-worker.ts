import { randomUUID } from "node:crypto";
import { relative } from "node:path";
import type { BudgetRequest, Run, Transition, Usage } from "@nightshift/core";
import {
  FixtureError,
  makeFixtureCandidate,
  verifyFixture,
} from "./fixture-git.js";

type Result<T> = { ok: true; value: T } | { ok: false; code: string };
type Lease = { runId: string; ownerId: string; fence: number };

export interface FixtureStore {
  readonly stateDirectory: string;
  status(id: string): Run | undefined;
  claimNext(owner: string, request: BudgetRequest, now: number): Result<Run>;
  heartbeat(lease: Lease, now: number): Result<void>;
  recoverStale(now: number): Result<Run>;
  recordDispatch(lease: Lease, request: string, now: number): Result<void>;
  recordUsage(
    lease: Lease,
    request: string,
    usage: Usage,
    now: number,
  ): Result<void>;
  recordFixtureEvidence(
    lease: Lease,
    evidence: { baseOid: string; candidateDigest: string; relativeKey: string },
    now: number,
  ): Result<void>;
  action(
    id: string,
    change: Extract<Transition, { type: "stop" | "pause" | "resume" }>,
  ): Result<Run>;
  finishStep(
    lease: Lease,
    change: Extract<
      Transition,
      { type: "provider_finished" | "verified" | "failed" | "terminated" }
    >,
  ): Result<Run>;
}

export async function workOwnedFixture(
  store: FixtureStore,
  waitingFor: string,
  outerSignal: AbortSignal,
  verify = verifyFixture,
): Promise<Result<Run>> {
  const requestId = randomUUID();
  const ownerId = randomUUID();
  store.recoverStale(Date.now());
  const claimed = store.claimNext(
    ownerId,
    {
      requestId,
      route: "deterministic",
      premium: false,
      ceilingMicroUsd: null,
    },
    Date.now(),
  );
  if (!claimed.ok) return claimed;
  const { value: run } = claimed;
  if (!run.attempt) return { ok: false, code: "INTERNAL" };
  const { fence, deadlineMs } = run.attempt;
  const lease = { runId: run.id, ownerId, fence };
  const controller = new AbortController();
  const sleep = Math.max(0, deadlineMs - Date.now());
  let lastHeartbeat = Date.now();
  const expiry = setTimeout(() => controller.abort(), sleep);

  function requestStop(): void {
    const latest = store.status(run.id);
    if (latest && latest.stopIntentMs === null) {
      store.action(run.id, {
        type: "stop",
        expectedVersion: latest.version,
        nowMs: Date.now(),
      });
    }
    controller.abort();
  }

  const poll = setInterval(() => {
    try {
      const current = store.status(run.id);
      const now = Date.now();
      if (
        !current ||
        current.stopIntentMs !== null ||
        (now - lastHeartbeat >= 5000 && !store.heartbeat(lease, now).ok)
      )
        controller.abort();
      if (now - lastHeartbeat >= 5000) lastHeartbeat = now;
    } catch {
      controller.abort();
    }
  }, 50);
  const foregroundStop = () => {
    try {
      requestStop();
    } catch {
      controller.abort();
    }
  };
  if (waitingFor === run.id) {
    outerSignal.addEventListener("abort", foregroundStop, { once: true });
    if (outerSignal.aborted) foregroundStop();
  }

  let dispatched = false;
  try {
    if (controller.signal.aborted) throw new FixtureError("STOPPED");
    const dispatch = store.recordDispatch(lease, requestId, Date.now());
    if (!dispatch.ok) throw new FixtureError("STOPPED");
    dispatched = true;
    const candidate = await makeFixtureCandidate(
      store.stateDirectory,
      controller.signal,
    );
    if (
      !store.recordUsage(
        lease,
        requestId,
        { kind: "not_applicable" },
        Date.now(),
      ).ok
    ) {
      throw new FixtureError("OWNERSHIP_UNCERTAIN");
    }
    if (
      !store.recordFixtureEvidence(
        lease,
        {
          baseOid: candidate.baseOid,
          candidateDigest: candidate.candidateDigest,
          relativeKey: relative(store.stateDirectory, candidate.path),
        },
        Date.now(),
      ).ok
    )
      throw new FixtureError("OWNERSHIP_UNCERTAIN");
    const latest = store.status(run.id);
    if (!latest) throw new FixtureError("OWNERSHIP_UNCERTAIN");
    const verifying = store.finishStep(lease, {
      type: "provider_finished",
      fence,
      candidateDigest: candidate.candidateDigest,
      expectedVersion: latest.version,
      nowMs: Date.now(),
    });
    if (!verifying.ok) throw new FixtureError("STOPPED");
    const passed = await verify(candidate, controller.signal);
    const current = store.status(run.id);
    if (!current) throw new FixtureError("OWNERSHIP_UNCERTAIN");
    const result = store.finishStep(lease, {
      ...(passed
        ? {
            type: "verified" as const,
            acceptanceMet: true,
            usageResolved: true,
          }
        : {
            type: "failed" as const,
            reason: "CHECK_FAILED" as const,
            retry: false,
            previousWorkResolved: true,
          }),
      fence,
      expectedVersion: current.version,
      nowMs: Date.now(),
      checks: current.requiredChecks.map((checkId) => ({
        checkId,
        candidateDigest: candidate.candidateDigest,
        outcome: passed ? "passed" : "failed",
      })),
    });
    if (!result.ok) throw new FixtureError("STOPPED");
    return result;
  } catch (cause) {
    const current = store.status(run.id);
    if (!current) return { ok: false, code: "CONFLICT" };
    const uncertain =
      cause instanceof FixtureError && cause.code === "OWNERSHIP_UNCERTAIN";
    if (
      dispatched &&
      !uncertain &&
      !store.recordUsage(
        lease,
        requestId,
        { kind: "not_applicable" },
        Date.now(),
      ).ok
    ) {
      return { ok: false, code: "QUARANTINED" };
    }
    if (current.stopIntentMs !== null || Date.now() >= deadlineMs) {
      return store.finishStep(lease, {
        type: "terminated",
        fence,
        confirmedEmpty: !uncertain,
        expectedVersion: current.version,
        nowMs: Date.now(),
      });
    }
    return store.finishStep(lease, {
      type: "failed",
      fence,
      reason:
        current.state === "verifying" ? "CHECK_FAILED" : "EXECUTION_FAILED",
      retry: false,
      previousWorkResolved: !uncertain,
      expectedVersion: current.version,
      nowMs: Date.now(),
    });
  } finally {
    clearInterval(poll);
    clearTimeout(expiry);
    outerSignal.removeEventListener("abort", foregroundStop);
  }
}
