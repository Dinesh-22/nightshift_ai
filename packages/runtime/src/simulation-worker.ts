import type {
  CheckEvidence,
  Clock,
  ExecutionResult,
  IdSource,
  Run,
} from "@nightshift/core";
import type { InMemoryQueue } from "./queue.js";

export interface SimulationAdapters {
  produce(signal: AbortSignal): Promise<ExecutionResult>;
  verify(
    digest: string,
    checks: readonly string[],
    signal: AbortSignal,
  ): Promise<readonly CheckEvidence[]>;
}

export async function workOnce(
  queue: InMemoryQueue,
  ids: IdSource,
  clock: Clock,
  adapters: SimulationAdapters,
  stop: { readonly runId: string; readonly signal: AbortSignal },
): Promise<Run | undefined> {
  const claimed = queue.claimNext(ids.next(), clock.utcMs());
  if (!claimed?.attempt) return claimed;
  const { id } = claimed;
  const { fence, id: attemptId } = claimed.attempt;
  const signal = id === stop.runId ? stop.signal : new AbortController().signal;

  function recordStop(): void {
    const run = queue.status(id);
    if (run && run.stopIntentMs === null) {
      queue.update(id, {
        type: "stop",
        expectedVersion: run.version,
        nowMs: clock.utcMs(),
      });
    }
  }

  signal.addEventListener("abort", recordStop, { once: true });
  if (signal.aborted) recordStop();
  let dispatched = false;
  let settled = false;
  try {
    if (!signal.aborted) {
      if (!queue.recordDispatch(id, attemptId))
        throw new Error("Dispatch not admitted");
      dispatched = true;
      const result = await adapters.produce(signal);
      const resolved = queue.recordSimulationOutcome(
        id,
        attemptId,
        result.outcome === "uncertain" ? "unknown" : "known",
      );
      if (!resolved) throw new Error("Settlement was rejected");
      settled = true;
      const current = queue.status(id);
      if (!current) return;
      if (result.outcome === "candidate" && !signal.aborted) {
        const verifying = queue.update(id, {
          type: "provider_finished",
          candidateDigest: result.candidateDigest,
          fence,
          expectedVersion: current.version,
          nowMs: clock.utcMs(),
        });
        if (verifying) {
          const checks = await adapters.verify(
            result.candidateDigest,
            current.requiredChecks,
            signal,
          );
          const latest = queue.status(id);
          if (!latest) return;
          const verified = queue.update(id, {
            type: "verified",
            checks,
            fence,
            usageResolved: true,
            acceptanceMet: true,
            expectedVersion: latest.version,
            nowMs: clock.utcMs(),
          });
          if (verified) return verified;
          return queue.update(id, {
            type: "failed",
            reason: "CHECK_FAILED",
            retry: false,
            previousWorkResolved: true,
            fence,
            expectedVersion: latest.version,
            nowMs: clock.utcMs(),
          });
        }
      }
      return queue.update(id, {
        type: "failed",
        reason: "EXECUTION_FAILED",
        retry: false,
        previousWorkResolved: result.outcome !== "uncertain",
        fence,
        expectedVersion: current.version,
        nowMs: clock.utcMs(),
      });
    }

    if (!queue.recordSimulationOutcome(id, attemptId, "skipped"))
      throw new Error("Admission could not close");
    const stopped = queue.status(id);
    if (!stopped) return;
    return queue.update(id, {
      type: "terminated",
      confirmedEmpty: true,
      fence,
      expectedVersion: stopped.version,
      nowMs: clock.utcMs(),
    });
  } catch {
    if (dispatched && !settled)
      queue.recordSimulationOutcome(id, attemptId, "unknown");
    const current = queue.status(id);
    if (!current) return;
    return queue.update(id, {
      type: "failed",
      reason: "EXECUTION_FAILED",
      retry: false,
      previousWorkResolved: false,
      fence,
      expectedVersion: current.version,
      nowMs: clock.utcMs(),
    });
  } finally {
    signal.removeEventListener("abort", recordStop);
  }
}
