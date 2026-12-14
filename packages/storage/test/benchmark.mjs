import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { arch, platform, release, tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { taskV1 } from "@nightshift/contracts";
import { SqliteStore } from "@nightshift/storage";

const runs = 1000;
const directory = await mkdtemp(join(tmpdir(), "nightshift-benchmark-"));
const store = new SqliteStore(directory);
const submissions = [];
const cancellations = [];
const replays = [];
const budget = { mode: { kind: "offline" }, maxCloud: 0, maxPremium: 0 };

function percentile(samples, fraction) {
  return [...samples].sort((a, b) => a - b)[
    Math.ceil(samples.length * fraction) - 1
  ];
}

function summary(samples) {
  return {
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
  };
}

try {
  assert.ok(
    store.enrollFixture("demo", {
      run: {
        revision: 1,
        maxAttempts: 1,
        runTimeoutMs: 60000,
        attemptTimeoutMs: 50000,
      },
      profile: "offline",
      operations: ["fixture.fix-sum"],
      checks: ["sum.regression"],
    }).ok,
  );
  const at = Date.now();
  for (let index = 0; index < runs; index++) {
    const task = taskV1.parse({
      schemaVersion: 1,
      id: `task-${index}`,
      projectId: "demo",
      operation: "fixture.fix-sum",
      title: "Offline benchmark",
      acceptance: ["sum.regression"],
      timeoutMs: 50000,
      policyProfile: "offline",
    });
    const start = performance.now();
    assert.ok(store.submit(task, `run-${index}`, at, budget).ok);
    submissions.push(performance.now() - start);
  }
  for (let index = 0; index < runs; index++) {
    const id = `run-${index}`;
    const snapshot = store.status(id);
    assert.ok(snapshot);
    const start = performance.now();
    const result = store.action(id, {
      type: "stop",
      expectedVersion: snapshot.version,
      nowMs: at + 1,
    });
    assert.ok(result.ok);
    assert.equal(result.value.state, "canceled");
    cancellations.push(performance.now() - start);

    const replayStart = performance.now();
    const events = store.events(id, 0);
    assert.equal(events.length, 2);
    replays.push(performance.now() - replayStart);
  }
  process.stdout.write(
    JSON.stringify(
      {
        host: {
          platform: platform(),
          arch: arch(),
          kernel: release(),
          node: process.version,
        },
        runs,
        submission: summary(submissions),
        queuedCancellation: summary(cancellations),
        journalReplay: summary(replays),
        peakRssKiB: process.resourceUsage().maxRSS,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  store.close();
  await rm(directory, { recursive: true, force: true });
}
