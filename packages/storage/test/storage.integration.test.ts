import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { taskV1 } from "@nightshift/contracts";
import { totals } from "@nightshift/core";
import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SqliteStore, type StorageResult } from "../src/index.js";

let directory: string;
let stores: SqliteStore[];
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "nightshift-store-"));
  stores = [];
});
afterEach(async () => {
  for (const store of stores) store.close();
  await rm(directory, { force: true, recursive: true });
});

function connect(path = directory): SqliteStore {
  const s = new SqliteStore(path);
  stores.push(s);
  return s;
}
function ok<T>(result: StorageResult<T>): T {
  if (!result.ok) throw Error(result.code);
  return result.value;
}
const fixturePolicy = {
  run: {
    revision: 1,
    runTimeoutMs: 60_000,
    attemptTimeoutMs: 45_000,
    maxAttempts: 2,
  },
  profile: "offline",
  checks: ["sum.regression"],
  operations: ["fixture.fix-sum"],
} as const;
const budget = {
  mode: { kind: "offline" },
  maxCloud: 0,
  maxPremium: 0,
} as const;
const lease = { runId: "run-1", ownerId: "owner-1", fence: 1 };
const request = {
  requestId: "request-1",
  route: "deterministic",
  ceilingMicroUsd: null,
  premium: false,
} as const;

function submit(store: SqliteStore, taskId = "sum-fix", runId = "run-1") {
  const spec = taskV1.parse({
    schemaVersion: 1,
    id: taskId,
    projectId: "demo",
    title: "Synthetic test",
    operation: "fixture.fix-sum",
    acceptance: ["sum.regression"],
    timeoutMs: 45_000,
    policyProfile: "offline",
  });
  return ok(store.submit(spec, runId, 100, budget));
}

it("recovers durable submission and preserves an ordered event journal", () => {
  const writer = connect();
  ok(writer.enrollFixture("demo", fixturePolicy));
  const queued = submit(writer);
  const reader = connect();
  expect(submit(reader)).toEqual(queued);
  const active = ok(writer.claimNext("owner-1", request, 101));
  expect(
    reader.claimNext("owner-2", { ...request, requestId: "request-2" }, 102),
  ).toEqual({ ok: false, code: "CONFLICT" });
  ok(writer.recordDispatch(lease, request.requestId, 102));
  expect(reader.recordDispatch(lease, request.requestId, 103)).toEqual({
    ok: false,
    code: "CONFLICT",
  });
  ok(
    writer.recordUsage(
      lease,
      request.requestId,
      { kind: "not_applicable" },
      103,
    ),
  );
  const verifying = ok(
    writer.finishStep(lease, {
      type: "provider_finished",
      fence: 1,
      candidateDigest: "candidate",
      nowMs: 104,
      expectedVersion: active.version,
    }),
  );
  const terminal = ok(
    writer.finishStep(lease, {
      type: "verified",
      fence: 1,
      nowMs: 105,
      expectedVersion: verifying.version,
      acceptanceMet: true,
      usageResolved: true,
      checks: [
        {
          checkId: "sum.regression",
          outcome: "passed",
          candidateDigest: "candidate",
        },
      ],
    }),
  );
  expect(reader.status(terminal.id)).toMatchObject({
    state: "succeeded",
    version: 4,
  });
  expect(reader.events(terminal.id, 1).map((event) => event.kind)).toEqual([
    "claim",
    "dispatched",
    "usage",
    "provider_finished",
    "verified",
  ]);
});

it("fences expired owners and never replays a durable intent automatically", () => {
  const owner = connect();
  ok(owner.enrollFixture("demo", fixturePolicy));
  submit(owner);
  submit(owner, "z-later", "run-2");
  ok(owner.claimNext("owner-1", request, 101));
  ok(owner.recordDispatch(lease, request.requestId, 102));
  const resumed = connect();
  expect(ok(resumed.recoverStale(15_101))).toMatchObject({
    state: "blocked",
    reason: "EXECUTION_UNCERTAIN",
    greatestFence: 2,
  });
  expect(owner.heartbeat(lease, 15_102)).toEqual({
    ok: false,
    code: "CONFLICT",
  });
  expect(
    resumed.claimNext(
      "owner-2",
      { ...request, requestId: "request-2" },
      15_102,
    ),
  ).toEqual({ ok: false, code: "QUARANTINED" });
  expect(resumed.events("run-1", 0).map((event) => event.kind)).toEqual([
    "submitted",
    "claim",
    "dispatched",
    "interrupted",
  ]);
});

it("holds a pre-intent interruption for explicit resume without an invocation replay", () => {
  const owner = connect();
  ok(owner.enrollFixture("demo", fixturePolicy));
  submit(owner);
  ok(owner.claimNext("owner-1", request, 101));
  const successor = connect();
  const paused = ok(successor.recoverStale(15_101));
  expect(paused.state).toBe("paused");
  expect(
    successor.claimNext("owner-2", { ...request, requestId: "second" }, 15_102),
  ).toEqual({ ok: false, code: "QUEUE_EMPTY" });
  ok(
    successor.action(paused.id, {
      type: "resume",
      previousWorkResolved: true,
      policyRevision: 1,
      expectedVersion: paused.version,
      nowMs: 15_103,
    }),
  );
  const claimed = ok(
    successor.claimNext("owner-2", { ...request, requestId: "second" }, 15_104),
  );
  expect(claimed).toMatchObject({
    attemptCount: 2,
    greatestFence: 3,
    state: "running",
  });
});

it("reserves and reconciles an exact-fit strict hold across SQLite connections", () => {
  const owner = connect();
  ok(owner.enrollFixture("demo", fixturePolicy));
  const spec = taskV1.parse({
    schemaVersion: 1,
    id: "strict",
    projectId: "demo",
    title: "Ledger test",
    operation: "fixture.fix-sum",
    acceptance: ["sum.regression"],
    timeoutMs: 45_000,
    policyProfile: "offline",
  });
  ok(
    owner.submit(spec, "run-1", 100, {
      mode: { kind: "api_strict", limitMicroUsd: 13 },
      maxCloud: 1,
      maxPremium: 0,
    }),
  );
  const reader = connect();
  ok(
    owner.claimNext(
      "owner-1",
      {
        requestId: "request-1",
        route: "api",
        premium: false,
        ceilingMicroUsd: 13,
      },
      101,
    ),
  );
  expect(totals(reader.budget("run-1"))).toMatchObject({ cloud: 1, held: 13 });
  ok(owner.recordDispatch(lease, "request-1", 102));
  ok(owner.recordUsage(lease, "request-1", { kind: "unknown" }, 103));
  expect(reader.budget("run-1").freeze).toBe("UNKNOWN_USAGE");
  expect(totals(reader.budget("run-1"))).toMatchObject({
    cloud: 1,
    held: 13,
    unknown: 1,
  });
});

it("rejects a linked database and a future schema", async () => {
  const source = await mkdtemp(join(directory, "target-"));
  connect(source);
  const linked = join(directory, "linked");
  await symlink(source, linked);
  expect(() => connect(linked)).toThrow("STATE_DIRECTORY_UNSAFE");
  const raw = new Database(join(source, "nightshift.sqlite"));
  try {
    raw.pragma("user_version = 2");
  } finally {
    raw.close();
  }
  expect(() => connect(source)).toThrow("SCHEMA_UNSUPPORTED");
});

it("publishes consistent backups that require reconciliation before dispatch", async () => {
  const owner = connect();
  ok(owner.enrollFixture("demo", fixturePolicy));
  submit(owner);
  const target = join(directory, "backup");
  await owner.backupTo(target);
  const backup = connect(target);
  expect(backup.status("run-1")?.state).toBe("queued");
  expect(backup.claimNext("owner-2", request, 150)).toEqual({
    ok: false,
    code: "QUARANTINED",
  });
  await expect(owner.backupTo(target)).rejects.toThrow(
    "BACKUP_DESTINATION_INVALID",
  );
});
