import { linkSync, lstatSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { TaskV1 } from "@nightshift/contracts";
import Database from "better-sqlite3";
import { z } from "zod";
import {
  applyTransition,
  checkedAdd,
  closeUndispatched,
  isUtcMs,
  markDispatched,
  newLedger,
  newRun,
  reserve,
  settle,
  totals,
  type BudgetLedger,
  type BudgetPolicy,
  type BudgetRequest,
  type Run,
  type Transition,
  type Usage,
} from "@nightshift/core";
import { migrate } from "./migration.js";
import { privateDatabasePath } from "./private-state.js";
import {
  budgetSnapshot,
  decode,
  decodeJson,
  decodeTaskRow,
  projectPolicy,
  projectRow,
  runSnapshot,
  storedRun,
  taskRow,
  workerRow,
  type ProjectPolicy,
} from "./rows.js";

const leaseMs = 15_000;
const rowId = z.object({ id: z.string() });
const activeRequest = z.object({ phase: z.string() });
const eventSchema = z.object({
  seq: z.number().int().positive(),
  kind: z.string(),
  at: z.number().int().nonnegative(),
  state: z.string(),
});

interface Lease {
  readonly runId: string;
  readonly ownerId: string;
  readonly fence: number;
}

export type StorageResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code:
        | "POLICY_DENIED"
        | "CONFLICT"
        | "NOT_FOUND"
        | "QUEUE_EMPTY"
        | "STALE_VERSION"
        | "STORE_BUSY"
        | "QUARANTINED";
    };

function accepted<T>(value: T): StorageResult<T> {
  return { ok: true, value };
}
function denied(
  code: Extract<StorageResult<never>, { ok: false }>["code"],
): StorageResult<never> {
  return { ok: false, code };
}
function leaseEnd(at: number): number | null {
  const end = checkedAdd(at, leaseMs);
  return isUtcMs(at) && end !== null && isUtcMs(end) ? end : null;
}

export class SqliteStore {
  readonly #db: Database.Database;

  constructor(directory: string) {
    this.#db = new Database(privateDatabasePath(directory), {
      timeout: 2000,
      fileMustExist: true,
    });
    try {
      const version = decode(
        z.object({ version: z.string() }),
        this.#db.prepare("SELECT sqlite_version() AS version").get(),
      ).version;
      const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
      if (
        major < 3 ||
        (major === 3 && (minor < 51 || (minor === 51 && patch < 3)))
      ) {
        throw new Error("SQLITE_VERSION_UNSUPPORTED");
      }
      this.#db.pragma("foreign_keys = ON");
      this.#db.pragma("synchronous = FULL");
      const mode: unknown = this.#db.pragma("journal_mode = WAL", {
        simple: true,
      });
      if (
        mode !== "wal" ||
        this.#db.pragma("synchronous", { simple: true }) !== 2 ||
        this.#db.pragma("foreign_keys", { simple: true }) !== 1
      )
        throw new Error("SQLITE_PRAGMA_FAILED");
      migrate(this.#db);
    } catch (cause) {
      this.#db.close();
      throw cause;
    }
  }

  get stateDirectory(): string {
    return dirname(this.#db.name);
  }

  close(): void {
    this.#db.close();
  }

  enrollFixture(id: string, policy: ProjectPolicy): StorageResult<string> {
    return this.#transaction(() => {
      const validated = decode(projectPolicy, policy);
      if (id !== "demo") return denied("POLICY_DENIED");
      const existing = this.#project(id);
      if (existing)
        return existing.snapshot === JSON.stringify(validated)
          ? accepted(id)
          : denied("CONFLICT");
      this.#db
        .prepare("INSERT INTO projects VALUES (?,?,?,?,1)")
        .run(
          id,
          "fixture:demo",
          "nightshift-synthetic-v1",
          policy.run.revision,
        );
      this.#db
        .prepare("INSERT INTO policies VALUES (?,?,?)")
        .run(id, policy.run.revision, JSON.stringify(validated));
      return accepted(id);
    });
  }

  projects() {
    return this.#db
      .prepare(
        "SELECT p.*,s.snapshot FROM projects p JOIN policies s ON s.project_id=p.id AND s.revision=p.active_revision ORDER BY p.id",
      )
      .all()
      .map((item: unknown) => {
        const row = decode(projectRow, item);
        return {
          id: row.id,
          displayName: "Synthetic demo",
          revision: row.active_revision,
          enabled: row.enabled === 1,
          policy: decodeJson(projectPolicy, row.snapshot),
        };
      });
  }

  task(id: string) {
    const row: unknown = this.#db
      .prepare("SELECT spec,digest FROM tasks WHERE id=?")
      .get(id);
    return row === undefined ? undefined : decodeTaskRow(row);
  }

  tasks() {
    return this.#db
      .prepare("SELECT spec,digest FROM tasks ORDER BY rowid DESC LIMIT 1000")
      .all()
      .map((row: unknown) => {
        const task = decodeTaskRow(row);
        const {
          id,
          projectId,
          title,
          priority,
          operation,
          dependsOn,
          acceptance,
          timeoutMs,
          policyProfile,
        } = task;
        return {
          id,
          projectId,
          title,
          priority,
          operation,
          dependsOn,
          acceptance,
          timeoutMs,
          policyProfile,
        };
      });
  }

  runs() {
    return this.#db
      .prepare(
        "SELECT r.snapshot,r.last_seq,r.project_id,t.spec FROM runs r JOIN tasks t ON t.id=r.task_id ORDER BY r.submitted_at DESC,r.id DESC LIMIT 1000",
      )
      .all()
      .map((item: unknown) => {
        const row = decode(
          storedRun.extend({ project_id: z.string(), spec: z.string() }),
          item,
        );
        return {
          ...decodeJson(runSnapshot, row.snapshot),
          lastSeq: row.last_seq,
          projectId: row.project_id,
          title: decodeTaskRow({ spec: row.spec, digest: "" }).title,
        };
      });
  }

  addDraft(spec: TaskV1): StorageResult<string> {
    return this.#transaction(() => {
      const project = this.#project(spec.projectId);
      if (
        !project?.enabled ||
        !this.#allows(spec, decodeJson(projectPolicy, project.snapshot))
      )
        return denied("POLICY_DENIED");
      return this.#saveDraft(spec);
    });
  }

  changeFixturePolicy(
    id: string,
    revision: number,
    patch: { enabled?: boolean; timeoutMs?: number; maxAttempts?: number },
  ): StorageResult<string> {
    return this.#transaction(() => {
      const project = this.#project(id);
      if (!project) return denied("NOT_FOUND");
      if (project.active_revision !== revision) return denied("CONFLICT");
      const policy = decodeJson(projectPolicy, project.snapshot);
      const next = checkedAdd(revision, 1);
      if (
        next === null ||
        (patch.enabled === true && !project.enabled) ||
        (patch.timeoutMs !== undefined &&
          (patch.timeoutMs < 1 ||
            patch.timeoutMs > policy.run.attemptTimeoutMs)) ||
        (patch.maxAttempts !== undefined &&
          (patch.maxAttempts < 1 || patch.maxAttempts > policy.run.maxAttempts))
      )
        return denied("POLICY_DENIED");
      const replacement = {
        ...policy,
        run: {
          ...policy.run,
          revision: next,
          attemptTimeoutMs: patch.timeoutMs ?? policy.run.attemptTimeoutMs,
          maxAttempts: patch.maxAttempts ?? policy.run.maxAttempts,
        },
      };
      this.#db
        .prepare("INSERT INTO policies VALUES (?,?,?)")
        .run(id, next, JSON.stringify(replacement));
      this.#db
        .prepare("UPDATE projects SET active_revision=?,enabled=? WHERE id=?")
        .run(
          next,
          patch.enabled === undefined ? project.enabled : Number(patch.enabled),
          id,
        );
      return accepted(id);
    });
  }

  idempotent(
    scope: string,
    key: string,
    digest: string,
    operation: () => StorageResult<string>,
  ): StorageResult<string> {
    return this.#transaction(() => {
      const prior: unknown = this.#db
        .prepare(
          "SELECT digest,resource_id FROM commands WHERE scope=? AND key=?",
        )
        .get(scope, key);
      if (prior) {
        const row = decode(
          z.object({ digest: z.string(), resource_id: z.string() }),
          prior,
        );
        return row.digest === digest
          ? accepted(row.resource_id)
          : denied("CONFLICT");
      }
      const result = operation();
      if (result.ok)
        this.#db
          .prepare("INSERT INTO commands VALUES (?,?,?,?)")
          .run(scope, key, digest, result.value);
      return result;
    });
  }

  #allows(spec: TaskV1, configuration: ProjectPolicy): boolean {
    return (
      configuration.operations.includes(spec.operation) &&
      spec.policyProfile === configuration.profile &&
      spec.acceptance.every((check) => configuration.checks.includes(check)) &&
      spec.timeoutMs <= configuration.run.attemptTimeoutMs
    );
  }

  #saveDraft(spec: TaskV1): StorageResult<string> {
    const text = JSON.stringify(spec);
    const digest = createHash("sha256").update(text).digest("hex");
    const saved: unknown = this.#db
      .prepare("SELECT spec,digest FROM tasks WHERE id=?")
      .get(spec.id);
    if (saved)
      return decode(taskRow, saved).digest === digest
        ? accepted(spec.id)
        : denied("CONFLICT");
    for (const dependency of spec.dependsOn) {
      if (
        !this.#db
          .prepare("SELECT 1 FROM tasks WHERE id=? AND project_id=?")
          .get(dependency, spec.projectId)
      )
        return denied("POLICY_DENIED");
    }
    this.#db
      .prepare("INSERT INTO tasks VALUES (?,?,?,?,?)")
      .run(spec.id, spec.projectId, digest, text, spec.priority);
    for (const dependency of spec.dependsOn)
      this.#db
        .prepare("INSERT INTO dependencies VALUES (?,?)")
        .run(spec.id, dependency);
    return accepted(spec.id);
  }

  submit(
    spec: TaskV1,
    id: string,
    nowMs: number,
    policy: BudgetPolicy,
  ): StorageResult<Run> {
    return this.#transaction(() => {
      const project = this.#project(spec.projectId);
      if (!project?.enabled) return denied("POLICY_DENIED");
      const configuration = decodeJson(projectPolicy, project.snapshot);
      if (!this.#allows(spec, configuration)) return denied("POLICY_DENIED");
      const existing: unknown = this.#db
        .prepare("SELECT snapshot,last_seq FROM runs WHERE task_id=?")
        .get(spec.id);
      if (existing) {
        const prior = this.task(spec.id);
        if (!prior || JSON.stringify(prior) !== JSON.stringify(spec))
          return denied("CONFLICT");
        return accepted(
          decodeJson(runSnapshot, decode(storedRun, existing).snapshot),
        );
      }
      if (this.#read(id)) return denied("CONFLICT");
      const saved = this.#saveDraft(spec);
      if (!saved.ok) return saved;
      const created = newRun(
        id,
        {
          id: spec.id,
          projectId: spec.projectId,
          operation: spec.operation,
          priority: spec.priority,
          dependsOn: spec.dependsOn,
          requiredChecks: spec.acceptance,
        },
        { ...configuration.run, attemptTimeoutMs: spec.timeoutMs },
        nowMs,
      );
      if (!created.ok) return denied("POLICY_DENIED");
      const run = created.run;
      this.#db
        .prepare("INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?)")
        .run(
          run.id,
          spec.id,
          spec.projectId,
          run.policy.revision,
          run.state,
          run.version,
          run.submittedAtMs,
          1,
          JSON.stringify(run),
        );
      const budget = newLedger(policy);
      this.#db
        .prepare("INSERT INTO budgets VALUES (?,?)")
        .run(id, JSON.stringify(decode(budgetSnapshot, budget)));
      this.#db
        .prepare("INSERT INTO events VALUES (?,?,?,?,?)")
        .run(id, 1, "submitted", nowMs, run.state);
      return accepted(run);
    });
  }

  status(id: string): Run | undefined {
    return this.#read(id)?.run;
  }

  recordFixtureEvidence(
    lease: Lease,
    input: { baseOid: string; candidateDigest: string; relativeKey: string },
    nowMs: number,
  ): StorageResult<void> {
    return this.#transaction(() => {
      const row = this.#read(lease.runId);
      if (
        !this.#owns(lease, nowMs) ||
        !row?.run.attempt ||
        !/^[a-f0-9]{40}$/.test(input.baseOid) ||
        !/^[a-f0-9]{64}$/.test(input.candidateDigest) ||
        !/^fixture-[a-zA-Z0-9]{6}\/candidate\/operation\.txt$/.test(
          input.relativeKey,
        )
      )
        return denied("CONFLICT");
      const insert = this.#db.prepare(
        "INSERT INTO artifacts VALUES (?,?,?,?,?,NULL)",
      );
      insert.run(
        row.run.attempt.id + ":base",
        row.run.attempt.id,
        "base-commit",
        input.baseOid,
        0,
      );
      insert.run(
        row.run.attempt.id + ":candidate",
        row.run.attempt.id,
        input.relativeKey,
        input.candidateDigest,
        4,
      );
      this.#append(lease.runId, row.seq, "progress", nowMs, row.run.state);
      return accepted(undefined);
    });
  }

  artifacts(id: string) {
    const rows: unknown[] = this.#db
      .prepare(
        "SELECT a.ordinal,t.relative_key,t.digest,t.size,t.expires_at FROM artifacts t JOIN attempts a ON a.id=t.attempt_id WHERE a.run_id=? ORDER BY a.ordinal,t.id",
      )
      .all(id);
    const artifact = z.object({
      ordinal: z.number().int(),
      relative_key: z.string(),
      digest: z.string(),
      size: z.number().int(),
      expires_at: z.number().int().nullable(),
    });
    return rows.map((row) => decode(artifact, row));
  }

  checks(id: string) {
    const rows: unknown[] = this.#db
      .prepare(
        "SELECT a.ordinal,c.check_id,c.candidate_digest,c.outcome FROM checks c JOIN attempts a ON a.id=c.attempt_id WHERE a.run_id=? ORDER BY a.ordinal,c.check_id",
      )
      .all(id);
    const check = z.object({
      ordinal: z.number().int(),
      check_id: z.string(),
      candidate_digest: z.string(),
      outcome: z.enum(["passed", "failed", "unrun"]),
    });
    return rows.map((row) => decode(check, row));
  }

  report(id: string) {
    return this.#db
      .transaction(() => {
        const row = this.#read(id);
        if (!row) return undefined;
        const snapshot = { ...row.run, lastSeq: row.seq };
        const artifacts = this.artifacts(id);
        const checks = this.checks(id);
        const ledger = this.budget(id);
        const attempts = this.#db
          .prepare(
            "SELECT ordinal,phase FROM attempts WHERE run_id=? ORDER BY ordinal",
          )
          .all(id)
          .map((attempt) =>
            decode(
              z.object({ ordinal: z.number().int(), phase: z.string() }),
              attempt,
            ),
          );
        const changes = artifacts
          .filter((item) => item.relative_key !== "base-commit")
          .map((item) => ({
            attempt: item.ordinal,
            path: "operation.txt",
            digest: item.digest,
          }));
        return {
          schemaVersion: 1 as const,
          snapshot,
          simulation: true,
          changes,
          checks,
          artifacts,
          commits: artifacts
            .filter((item) => item.relative_key === "base-commit")
            .map((item) => item.digest),
          attempts,
          totals: { [snapshot.state]: 1 },
          securityFindings: [],
          usage: {
            ...totals(ledger),
            mode: ledger.policy.mode.kind,
            freeze: ledger.freeze,
            records: ledger.entries.map(
              ({ requestId, route, dispatched, ceilingMicroUsd, receipt }) => ({
                requestId,
                route,
                dispatched,
                ceilingMicroUsd,
                receipt,
              }),
            ),
          },
          limitations: ["Synthetic fixture only"],
          nextActions: ["Review fixture evidence locally"],
        };
      })
      .deferred();
  }

  events(id: string, after: number) {
    const rows: unknown[] = this.#db
      .prepare(
        "SELECT seq,kind,at,state FROM events WHERE run_id=? AND seq>? ORDER BY seq LIMIT 100",
      )
      .all(id, after);
    return rows.map((row) => decode(eventSchema, row));
  }

  budget(id: string): BudgetLedger {
    const row = decode(
      z.object({ snapshot: z.string() }),
      this.#db.prepare("SELECT snapshot FROM budgets WHERE run_id=?").get(id),
    );
    return decodeJson(budgetSnapshot, row.snapshot);
  }

  claimNext(
    ownerId: string,
    request: BudgetRequest,
    nowMs: number,
  ): StorageResult<Run> {
    return this.#transaction(() => {
      if (
        this.#db
          .prepare("SELECT 1 FROM store_meta WHERE key=?")
          .get("restore_required")
      )
        return denied("QUARANTINED");
      const worker = this.#worker();
      if (worker.run_id !== null)
        return denied(worker.recovering === 1 ? "QUARANTINED" : "CONFLICT");
      const end = leaseEnd(nowMs);
      const fence = checkedAdd(worker.generation, 1);
      if (!ownerId || end === null || fence === null)
        return denied("POLICY_DENIED");
      const candidates: unknown[] = this.#db
        .prepare(
          `
        SELECT r.id FROM runs r JOIN tasks t ON t.id=r.task_id
        WHERE r.state='queued' ORDER BY t.priority DESC,r.submitted_at,r.task_id
      `,
        )
        .all();
      for (const candidate of candidates) {
        const id = decode(rowId, candidate).id;
        const row = this.#read(id);
        if (!row) continue;
        const { run, seq } = row;
        const dependency: unknown[] = this.#db
          .prepare(
            `
          SELECT r.state FROM dependencies d LEFT JOIN runs r ON r.task_id=d.requires_id WHERE d.task_id=?
        `,
          )
          .all(run.taskId);
        const states = dependency.map(
          (item) =>
            decode(z.object({ state: z.string().nullable() }), item).state,
        );
        if (
          states.some(
            (state) =>
              state === "failed" ||
              state === "timed_out" ||
              state === "canceled",
          )
        ) {
          this.#advance(run, seq, {
            type: "block",
            reason: "DEPENDENCY_FAILED",
            expectedVersion: run.version,
            nowMs,
          });
          continue;
        }
        if (states.some((state) => state !== "succeeded")) continue;
        const valid: unknown = this.#db
          .prepare(
            `
          SELECT 1 FROM runs r JOIN projects p ON p.id=r.project_id
          WHERE r.id=? AND p.enabled=1 AND r.policy_revision=p.active_revision
        `,
          )
          .get(id);
        if (!valid) {
          this.#advance(run, seq, {
            type: "block",
            reason: "POLICY_DENIED",
            expectedVersion: run.version,
            nowMs,
          });
          continue;
        }
        if (run.deadlineMs !== null && run.deadlineMs <= nowMs) {
          this.#advance(run, seq, {
            type: "expire",
            expectedVersion: run.version,
            nowMs,
          });
          continue;
        }
        const ledger = reserve(this.budget(id), request);
        if (!ledger.ok) {
          this.#advance(run, seq, {
            type: "block",
            reason: "POLICY_DENIED",
            expectedVersion: run.version,
            nowMs,
          });
          continue;
        }
        const next = this.#advance(run, seq, {
          type: "claim",
          attemptId: request.requestId,
          fence,
          expectedVersion: run.version,
          nowMs,
        });
        if (!next?.attempt) return denied("CONFLICT");
        this.#db
          .prepare("INSERT INTO attempts VALUES (?,?,?,?,?)")
          .run(request.requestId, id, next.attempt.ordinal, fence, "claimed");
        this.#db
          .prepare("INSERT INTO requests VALUES (?,?,?)")
          .run(request.requestId, request.route, "reserved");
        if (request.ceilingMicroUsd !== null) {
          this.#db
            .prepare("INSERT INTO reservations VALUES (?,?)")
            .run(request.requestId, request.ceilingMicroUsd);
        }
        this.#writeBudget(id, ledger.ledger);
        this.#db
          .prepare(
            "UPDATE worker SET run_id=?,owner_id=?,generation=?,heartbeat_at=?,expires_at=?,recovering=0 WHERE slot=1",
          )
          .run(id, ownerId, fence, nowMs, end);
        return accepted(next);
      }
      return denied("QUEUE_EMPTY");
    });
  }

  heartbeat(lease: Lease, nowMs: number): StorageResult<void> {
    return this.#transaction(() => {
      const end = leaseEnd(nowMs);
      if (end === null || !this.#owns(lease, nowMs)) return denied("CONFLICT");
      this.#db
        .prepare("UPDATE worker SET heartbeat_at=?,expires_at=? WHERE slot=1")
        .run(nowMs, end);
      return accepted(undefined);
    });
  }

  recordDispatch(
    lease: Lease,
    requestId: string,
    nowMs: number,
  ): StorageResult<void> {
    return this.#transaction(() => {
      const run = this.#read(lease.runId);
      if (
        !this.#owns(lease, nowMs) ||
        !run ||
        run.run.attempt?.id !== requestId ||
        run.run.state !== "running" ||
        run.run.stopIntentMs !== null ||
        nowMs >= run.run.attempt.deadlineMs
      )
        return denied("CONFLICT");
      const next = markDispatched(this.budget(lease.runId), requestId);
      if (!next.ok) return denied("CONFLICT");
      this.#writeBudget(lease.runId, next.ledger);
      this.#db
        .prepare("UPDATE requests SET phase='dispatch_intent' WHERE id=?")
        .run(requestId);
      this.#append(lease.runId, run.seq, "dispatched", nowMs, run.run.state);
      return accepted(undefined);
    });
  }

  recordUsage(
    lease: Lease,
    requestId: string,
    usage: Usage,
    nowMs: number,
  ): StorageResult<void> {
    return this.#transaction(() => {
      if (
        !this.#owns(lease, nowMs) ||
        this.status(lease.runId)?.attempt?.id !== requestId
      )
        return denied("CONFLICT");
      const ledger = this.budget(lease.runId);
      const next = settle(ledger, requestId, usage);
      if (!next.ok) return denied("CONFLICT");
      if (next.ledger === ledger) return accepted(undefined);
      this.#writeBudget(lease.runId, next.ledger);
      const recorded = next.ledger.entries.find(
        (entry) => entry.requestId === requestId,
      )?.receipt;
      this.#db
        .prepare(
          "INSERT INTO usage VALUES (?,?) ON CONFLICT(request_id) DO NOTHING",
        )
        .run(requestId, JSON.stringify(recorded));
      this.#db
        .prepare("UPDATE requests SET phase='settled' WHERE id=?")
        .run(requestId);
      const row = this.#read(lease.runId);
      if (!row) throw new Error("STORE_CORRUPT");
      this.#append(lease.runId, row.seq, "usage", nowMs, row.run.state);
      return accepted(undefined);
    });
  }

  action(
    id: string,
    event: Extract<Transition, { type: "stop" | "pause" | "resume" }>,
  ): StorageResult<Run> {
    return this.#transaction(() => {
      const row = this.#read(id);
      if (!row) return denied("NOT_FOUND");
      if (row.run.reason === "EXECUTION_UNCERTAIN" && event.type === "resume")
        return denied("QUARANTINED");
      const next = this.#advance(row.run, row.seq, event);
      return next ? accepted(next) : denied("CONFLICT");
    });
  }

  finishStep(
    lease: Lease,
    event: Extract<
      Transition,
      { type: "provider_finished" | "verified" | "failed" | "terminated" }
    >,
  ): StorageResult<Run> {
    return this.#transaction(() => {
      const row = this.#read(lease.runId);
      if (!row?.run.attempt || !this.#owns(lease, event.nowMs))
        return denied("CONFLICT");
      const attempt = row.run.attempt;
      const ledger = this.budget(lease.runId);
      const entry = ledger.entries.find(
        (item) => item.requestId === attempt.id,
      );
      if (!entry) throw new Error("STORE_CORRUPT");
      if (
        event.type === "provider_finished" &&
        (!entry.dispatched || entry.receipt === null)
      )
        return denied("CONFLICT");
      if (
        event.type === "verified" &&
        (ledger.freeze || entry.receipt === null)
      )
        return denied("QUARANTINED");
      if (
        ((event.type === "failed" && event.previousWorkResolved) ||
          (event.type === "terminated" && event.confirmedEmpty)) &&
        entry.dispatched &&
        (entry.receipt === null || ledger.freeze)
      )
        return denied("QUARANTINED");
      const next = this.#advance(row.run, row.seq, event);
      if (!next) return denied("CONFLICT");
      if (
        event.type === "terminated" &&
        !entry.dispatched &&
        event.confirmedEmpty
      ) {
        const closed = closeUndispatched(ledger, attempt.id);
        if (!closed.ok) throw new Error("STORE_CORRUPT");
        this.#writeBudget(lease.runId, closed.ledger);
        this.#db
          .prepare("UPDATE requests SET phase='skipped' WHERE id=?")
          .run(attempt.id);
      }
      const evidence =
        (event.type === "verified" && next.state === "succeeded") ||
        (event.type === "failed" && next.reason === "CHECK_FAILED")
          ? event.checks
          : undefined;
      if (evidence) {
        for (const check of evidence) {
          this.#db
            .prepare("INSERT INTO checks VALUES (?,?,?,?)")
            .run(
              attempt.id,
              check.checkId,
              check.candidateDigest,
              check.outcome,
            );
        }
      }
      this.#db
        .prepare("UPDATE attempts SET phase=? WHERE id=?")
        .run(next.state, attempt.id);
      if (next.state === "blocked")
        this.#db.prepare("UPDATE worker SET recovering=1 WHERE slot=1").run();
      else if (next.state !== "running" && next.state !== "verifying")
        this.#release();
      return accepted(next);
    });
  }

  recoverStale(nowMs: number): StorageResult<Run> {
    return this.#transaction(() => {
      const slot = this.#worker();
      if (slot.run_id === null) return denied("QUEUE_EMPTY");
      if (slot.recovering) return denied("QUARANTINED");
      if (!isUtcMs(nowMs) || nowMs < slot.expires_at) return denied("CONFLICT");
      const row = this.#read(slot.run_id);
      const nextFence = checkedAdd(slot.generation, 1);
      if (!row?.run.attempt || nextFence === null)
        throw new Error("STORE_CORRUPT");
      const attempt = row.run.attempt;
      const next = this.#advance(row.run, row.seq, {
        type: "interrupted",
        previousFence: slot.generation,
        recoveryFence: nextFence,
        expectedVersion: row.run.version,
        nowMs,
      });
      if (!next) return denied("CONFLICT");
      this.#db
        .prepare("UPDATE attempts SET phase='interrupted' WHERE id=?")
        .run(attempt.id);
      this.#db
        .prepare("UPDATE worker SET generation=?,recovering=1 WHERE slot=1")
        .run(nextFence);
      const request = decode(
        activeRequest,
        this.#db
          .prepare("SELECT phase FROM requests WHERE id=?")
          .get(attempt.id),
      );
      if (request.phase === "reserved") {
        const closed = closeUndispatched(this.budget(slot.run_id), attempt.id);
        if (!closed.ok) throw new Error("STORE_CORRUPT");
        this.#writeBudget(slot.run_id, closed.ledger);
        this.#db
          .prepare("UPDATE requests SET phase='skipped' WHERE id=?")
          .run(attempt.id);
        // No job launch could have followed a missing durable intent. Require an explicit resume.
        const resumed = this.#advance(next, row.seq + 1, {
          type: "resume",
          previousWorkResolved: true,
          policyRevision: next.policy.revision,
          expectedVersion: next.version,
          nowMs,
        });
        const safe =
          resumed?.state === "queued"
            ? this.#advance(resumed, row.seq + 2, {
                type: "pause",
                expectedVersion: resumed.version,
                nowMs,
              })
            : resumed;
        if (safe) {
          this.#release();
          return accepted(safe);
        }
      }
      return accepted(next);
    });
  }

  async backupTo(directory: string): Promise<void> {
    const expected = join(directory, "nightshift.sqlite");
    if (
      expected === this.#db.name ||
      lstatSync(expected, { throwIfNoEntry: false })
    ) {
      throw new Error("BACKUP_DESTINATION_INVALID");
    }
    const stage = privateDatabasePath(
      directory,
      `.backup-${randomUUID()}.sqlite`,
    );
    try {
      await this.#db.backup(stage);
      const restored = new Database(stage, { fileMustExist: true });
      try {
        const foreignKeys: unknown = restored.pragma("foreign_key_check");
        if (
          restored.pragma("integrity_check", { simple: true }) !== "ok" ||
          !Array.isArray(foreignKeys) ||
          foreignKeys.length > 0
        )
          throw new Error("BACKUP_INTEGRITY_FAILED");
        restored
          .prepare(
            "INSERT OR REPLACE INTO store_meta VALUES ('restore_required','1')",
          )
          .run();
        restored.pragma("journal_mode = DELETE");
      } finally {
        restored.close();
      }
      linkSync(stage, expected);
    } finally {
      unlinkSync(stage);
    }
  }

  #release(): void {
    this.#db
      .prepare(
        "UPDATE worker SET run_id=NULL,owner_id=NULL,heartbeat_at=0,expires_at=0,recovering=0 WHERE slot=1",
      )
      .run();
  }

  #read(id: string) {
    const raw: unknown = this.#db
      .prepare("SELECT snapshot,last_seq FROM runs WHERE id=?")
      .get(id);
    if (!raw) return;
    const row = decode(storedRun, raw);
    return { run: decodeJson(runSnapshot, row.snapshot), seq: row.last_seq };
  }

  #worker() {
    return decode(
      workerRow,
      this.#db.prepare("SELECT * FROM worker WHERE slot=1").get(),
    );
  }

  #owns(lease: Lease, nowMs: number): boolean {
    const slot = this.#worker();
    return (
      isUtcMs(nowMs) &&
      slot.recovering === 0 &&
      slot.run_id === lease.runId &&
      slot.owner_id === lease.ownerId &&
      slot.generation === lease.fence &&
      nowMs >= slot.heartbeat_at &&
      nowMs < slot.expires_at
    );
  }

  #project(id: string) {
    const row: unknown = this.#db
      .prepare(
        `
      SELECT p.*,s.snapshot FROM projects p JOIN policies s ON s.project_id=p.id AND s.revision=p.active_revision WHERE p.id=?
    `,
      )
      .get(id);
    return row === undefined ? undefined : decode(projectRow, row);
  }

  #append(
    id: string,
    previous: number,
    kind: string,
    now: number,
    state: string,
  ): void {
    const seq = checkedAdd(previous, 1);
    if (seq === null) throw new Error("STORE_CORRUPT");
    this.#db
      .prepare("INSERT INTO events VALUES (?,?,?,?,?)")
      .run(id, seq, kind, now, state);
    this.#db.prepare("UPDATE runs SET last_seq=? WHERE id=?").run(seq, id);
  }

  #advance(run: Run, seq: number, event: Transition): Run | undefined {
    const next = applyTransition(run, event);
    if (!next.ok) return;
    const result = next.run;
    this.#db
      .prepare("UPDATE runs SET snapshot=?,state=?,version=? WHERE id=?")
      .run(JSON.stringify(result), result.state, result.version, run.id);
    this.#append(run.id, seq, event.type, event.nowMs, result.state);
    return result;
  }

  #writeBudget(runId: string, ledger: BudgetLedger): void {
    this.#db
      .prepare("UPDATE budgets SET snapshot=? WHERE run_id=?")
      .run(JSON.stringify(ledger), runId);
  }

  #transaction<T>(operation: () => StorageResult<T>): StorageResult<T> {
    try {
      return this.#db.transaction(operation).immediate();
    } catch (cause) {
      if (
        cause instanceof Database.SqliteError &&
        cause.code.startsWith("SQLITE_BUSY")
      )
        return denied("STORE_BUSY");
      throw cause;
    }
  }
}
