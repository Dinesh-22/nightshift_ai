import type { TaskV1 } from "@nightshift/contracts";
import {
  applyTransition,
  closeUndispatched,
  markDispatched,
  newLedger,
  reserve,
  selectRoute,
  settle,
  type BudgetLedger,
  checkedAdd,
  newRun,
  type Run,
  type RunPolicy,
  type Transition,
} from "@nightshift/core";
import { toSchedulingTask } from "./task-mapping.js";

export interface EnrolledProject {
  readonly id: string;
  readonly enabled: boolean;
  readonly operations: readonly string[];
  readonly checks: readonly string[];
  readonly profile: string;
  readonly policy: RunPolicy;
}

type QueueError = "INVALID_INPUT" | "NOT_FOUND" | "CONFLICT" | "POLICY_DENIED";
type QueueResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: QueueError };

function ok<T>(value: T): QueueResult<T> {
  return { ok: true, value };
}
function deny(code: QueueError): QueueResult<never> {
  return { ok: false, code };
}

function compareIds(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

export class InMemoryQueue {
  readonly #projects = new Map<string, EnrolledProject>();
  readonly #drafts = new Map<string, TaskV1>();
  readonly #runs = new Map<string, Run>();
  readonly #taskRuns = new Map<string, string>();
  readonly #ledgers = new Map<string, BudgetLedger>();
  #activeRun: string | null = null;
  #lastFence = 0;

  enroll(project: EnrolledProject): QueueResult<string> {
    if (this.#projects.has(project.id)) return deny("CONFLICT");
    this.#projects.set(project.id, structuredClone(project));
    return ok(project.id);
  }

  addDraft(task: TaskV1): QueueResult<string> {
    const previous = this.#drafts.get(task.id);
    if (previous) {
      return JSON.stringify(previous) === JSON.stringify(task)
        ? ok(task.id)
        : deny("CONFLICT");
    }
    const project = this.#projects.get(task.projectId);
    if (!project) return deny("NOT_FOUND");
    if (!this.#authorized(task, project)) return deny("POLICY_DENIED");

    // A new immutable draft can reference only existing drafts in the same project.
    // Every edge points backward in creation order, which excludes cycles.
    if (
      task.dependsOn.some(
        (id) => this.#drafts.get(id)?.projectId !== task.projectId,
      )
    ) {
      return deny("INVALID_INPUT");
    }
    this.#drafts.set(task.id, structuredClone(task));
    return ok(task.id);
  }

  submit(taskId: string, runId: string, nowMs: number): QueueResult<Run> {
    const previous = this.#runForTask(taskId);
    if (previous) return ok(structuredClone(previous));
    const task = this.#drafts.get(taskId);
    if (!task) return deny("NOT_FOUND");
    const project = this.#projects.get(task.projectId);
    if (!project || !this.#authorized(task, project))
      return deny("POLICY_DENIED");
    if (this.#runs.has(runId)) return deny("CONFLICT");
    const timeout = Math.min(task.timeoutMs, project.policy.attemptTimeoutMs);
    const result = newRun(
      runId,
      toSchedulingTask(task),
      { ...project.policy, attemptTimeoutMs: timeout },
      nowMs,
    );
    if (!result.ok) return deny("INVALID_INPUT");
    this.#taskRuns.set(task.id, runId);
    this.#runs.set(runId, result.run);
    return ok(structuredClone(result.run));
  }

  status(runId: string): Run | undefined {
    const run = this.#runs.get(runId);
    return run && structuredClone(run);
  }

  claimNext(attemptId: string, nowMs: number): Run | undefined {
    if (this.#activeRun !== null) return;
    const candidates = [...this.#drafts.values()]
      .flatMap((task) => {
        const run = this.#runForTask(task.id);
        return run?.state === "queued" ? [{ task, run }] : [];
      })
      .sort(
        (a, b) =>
          b.task.priority - a.task.priority ||
          a.run.submittedAtMs - b.run.submittedAtMs ||
          compareIds(a.task.id, b.task.id),
      );

    for (const { task, run } of candidates) {
      const dependencyRuns = task.dependsOn.map((id) => this.#runForTask(id));
      if (
        dependencyRuns.some(
          (dependency) =>
            dependency &&
            ((dependency.finishedAtMs !== null &&
              dependency.state !== "succeeded") ||
              dependency.reason === "DEPENDENCY_FAILED"),
        )
      ) {
        this.update(run.id, {
          type: "block",
          reason: "DEPENDENCY_FAILED",
          expectedVersion: run.version,
          nowMs,
        });
        continue;
      }
      if (
        dependencyRuns.some((dependency) => dependency?.state !== "succeeded")
      )
        continue;
      const project = this.#projects.get(task.projectId);
      if (
        !project ||
        project.policy.revision !== run.policy.revision ||
        !this.#authorized(task, project)
      ) {
        this.update(run.id, {
          type: "block",
          reason: "POLICY_DENIED",
          expectedVersion: run.version,
          nowMs,
        });
        continue;
      }
      if (run.deadlineMs !== null && nowMs >= run.deadlineMs) {
        this.update(run.id, {
          type: "expire",
          expectedVersion: run.version,
          nowMs,
        });
        continue;
      }
      const fence = checkedAdd(this.#lastFence, 1);
      if (fence === null) return;
      const selected = selectRoute(
        {
          operation: task.operation,
          nowMs,
          deadlineMs: run.deadlineMs ?? Number.MAX_SAFE_INTEGER,
          policyRevision: run.policy.revision,
          currentRevision: project.policy.revision,
        },
        {
          allowedRoutes: ["simulation"],
          allowedDestinations: ["memory"],
          preferredCloud: null,
          cloudEnabled: false,
          strictSpend: true,
        },
        [
          {
            id: "simulation",
            kind: "deterministic",
            model: null,
            effort: null,
            destination: "memory",
            operations: project.operations,
            available: true,
            isolationVerified: true,
            boundedCancellation: true,
            strictCostBound: false,
            tier: 0,
            premium: false,
          },
        ],
      );
      if (!selected.ok) continue;
      const ledger =
        this.#ledgers.get(run.id) ??
        newLedger({ mode: { kind: "offline" }, maxCloud: 0, maxPremium: 0 });
      const admitted = reserve(ledger, {
        requestId: attemptId,
        route: selected.route.kind,
        premium: selected.route.premium,
        ceilingMicroUsd: null,
      });
      if (!admitted.ok) return;
      const next = this.#apply(run.id, {
        type: "claim",
        attemptId,
        fence,
        expectedVersion: run.version,
        nowMs,
      });
      if (!next) return;
      this.#ledgers.set(run.id, admitted.ledger);
      this.#lastFence = fence;
      this.#activeRun = run.id;
      return next;
    }
  }

  recordDispatch(runId: string, attemptId: string): boolean {
    const ledger = this.#ledgers.get(runId);
    if (
      !ledger ||
      this.#activeRun !== runId ||
      this.#runs.get(runId)?.attempt?.id !== attemptId
    )
      return false;
    const next = markDispatched(ledger, attemptId);
    if (!next.ok) return false;
    this.#ledgers.set(runId, next.ledger);
    return true;
  }

  recordSimulationOutcome(
    runId: string,
    attemptId: string,
    outcome: "known" | "unknown" | "skipped",
  ): boolean {
    const ledger = this.#ledgers.get(runId);
    if (
      !ledger ||
      this.#activeRun !== runId ||
      this.#runs.get(runId)?.attempt?.id !== attemptId
    )
      return false;
    const next =
      outcome === "skipped"
        ? closeUndispatched(ledger, attemptId)
        : settle(ledger, attemptId, {
            kind: outcome === "known" ? "not_applicable" : "unknown",
          });
    if (!next.ok) return false;
    this.#ledgers.set(runId, next.ledger);
    return true;
  }

  update(
    runId: string,
    event: Exclude<Transition, { type: "claim" }>,
  ): Run | undefined {
    if (event.type === "interrupted" || "fence" in event) {
      if (this.#activeRun !== runId) return;
    }
    return this.#apply(runId, event);
  }

  #apply(runId: string, event: Transition): Run | undefined {
    const run = this.#runs.get(runId);
    if (!run) return;
    const next = applyTransition(run, event);
    if (!next.ok) return;
    this.#runs.set(runId, next.run);

    if (
      this.#activeRun === runId &&
      next.run.state !== "running" &&
      next.run.state !== "verifying" &&
      next.run.reason !== "EXECUTION_UNCERTAIN"
    )
      this.#activeRun = null;
    return structuredClone(next.run);
  }

  #runForTask(taskId: string): Run | undefined {
    const runId = this.#taskRuns.get(taskId);
    return runId === undefined ? undefined : this.#runs.get(runId);
  }

  #authorized(task: TaskV1, project: EnrolledProject): boolean {
    return (
      project.enabled &&
      task.policyProfile === project.profile &&
      project.operations.includes(task.operation) &&
      task.acceptance.every((id) => project.checks.includes(id)) &&
      task.timeoutMs <= project.policy.attemptTimeoutMs
    );
  }
}
