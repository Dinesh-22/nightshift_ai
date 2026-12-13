import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { taskV1 } from "@nightshift/contracts";
import { SqliteStore } from "@nightshift/storage";

const reservation = {
  route: "deterministic",
  premium: false,
  ceilingMicroUsd: null,
};
const lease = { runId: "run-1", ownerId: "first", fence: 1 };

function ok(result) {
  assert.equal(result.ok, true);
  return result.value;
}

function prepare(directory) {
  const store = new SqliteStore(directory);
  try {
    ok(
      store.enrollFixture("demo", {
        run: {
          revision: 1,
          maxAttempts: 2,
          runTimeoutMs: 60_000,
          attemptTimeoutMs: 50_000,
        },
        profile: "offline",
        operations: ["fixture.fix-sum"],
        checks: ["sum.regression"],
      }),
    );
    const task = taskV1.parse({
      schemaVersion: 1,
      id: "fixture",
      projectId: "demo",
      operation: "fixture.fix-sum",
      title: "Fixture",
      acceptance: ["sum.regression"],
      timeoutMs: 50_000,
      policyProfile: "offline",
    });
    ok(
      store.submit(task, "run-1", 100, {
        mode: { kind: "offline" },
        maxCloud: 0,
        maxPremium: 0,
      }),
    );
  } finally {
    store.close();
  }
}

async function withState(callback) {
  const directory = await mkdtemp(
    join(tmpdir(), "nightshift-storage-process-"),
  );
  try {
    prepare(directory);
    await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function worker(directory, owner, boundary) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), "worker", directory, owner, boundary],
      {
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
        timeout: 8000,
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`Worker exited ${code}. ${stderr.slice(0, 500)}`));
    });
  });
}

if (process.argv[2] === "worker") {
  const [, , , directory, ownerId, boundary] = process.argv;
  const requestId = `request-${ownerId}`;
  const store = new SqliteStore(directory);
  const result = store.claimNext(ownerId, { ...reservation, requestId }, 101);
  if (result.ok && boundary !== "claim") {
    ok(store.recordDispatch({ ...lease, ownerId }, requestId, 102));
    if (boundary === "settled")
      ok(
        store.recordUsage(
          { ...lease, ownerId },
          requestId,
          { kind: "not_applicable" },
          103,
        ),
      );
  }
  writeSync(1, result.ok ? "CLAIMED\n" : `${result.code}\n`);
  process.exit(0);
} else {
  test("only one of two SQLite worker processes claims the run", async () =>
    withState(async (directory) => {
      const replies = await Promise.all([
        worker(directory, "first", "claim"),
        worker(directory, "second", "claim"),
      ]);
      assert.deepEqual(replies.sort(), ["CLAIMED", "CONFLICT"]);
    }));
  for (const boundary of ["intent", "settled"]) {
    test(`crash after ${boundary} fences the old worker and preserves quarantine`, async () =>
      withState(async (directory) => {
        assert.equal(await worker(directory, "first", boundary), "CLAIMED");
        const resumed = new SqliteStore(directory);
        try {
          const recovered = ok(resumed.recoverStale(15_101));
          assert.equal(recovered.reason, "EXECUTION_UNCERTAIN");
          assert.deepEqual(resumed.heartbeat(lease, 15_102), {
            ok: false,
            code: "CONFLICT",
          });
          assert.deepEqual(
            resumed.claimNext(
              "second",
              { ...reservation, requestId: "retry" },
              15_103,
            ),
            { ok: false, code: "QUARANTINED" },
          );
        } finally {
          resumed.close();
        }
      }));
  }
}
