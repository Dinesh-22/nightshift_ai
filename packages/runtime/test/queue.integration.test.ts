import { taskV1 } from "@nightshift/contracts";
import { describe, expect, it } from "vitest";
import {
  InMemoryQueue,
  workOnce,
  type SimulationAdapters,
} from "../src/index.js";

function makeQueue(): InMemoryQueue {
  const queue = new InMemoryQueue();
  queue.enroll({
    id: "demo",
    enabled: true,
    operations: ["verify"],
    checks: ["test"],
    profile: "offline",
    policy: {
      revision: 1,
      maxAttempts: 2,
      runTimeoutMs: 10_000,
      attemptTimeoutMs: 5_000,
    },
  });
  return queue;
}

function draft(id: string, priority = 50, dependsOn: string[] = []) {
  return taskV1.parse({
    schemaVersion: 1,
    id,
    title: id,
    projectId: "demo",
    operation: "verify",
    acceptance: ["test"],
    timeoutMs: 5_000,
    policyProfile: "offline",
    priority,
    dependsOn,
  });
}

function submit(
  queue: InMemoryQueue,
  id: string,
  at: number,
  priority = 50,
  dependsOn: string[] = [],
) {
  expect(queue.addDraft(draft(id, priority, dependsOn)).ok).toBe(true);
  expect(queue.submit(id, `run-${id}`, at).ok).toBe(true);
}

const adapters: SimulationAdapters = {
  async produce() {
    return { outcome: "candidate", candidateDigest: "frozen" };
  },
  async verify(digest) {
    return [{ outcome: "passed", checkId: "test", candidateDigest: digest }];
  },
};
const clock = { utcMs: () => 150, monotonicMs: () => 50 };

function wait(
  queue: InMemoryQueue,
  runId: string,
  signal = new AbortController().signal,
  scenario = adapters,
) {
  return workOnce(queue, { next: () => "fake-attempt" }, clock, scenario, {
    runId,
    signal,
  });
}

describe("process-local queue", () => {
  it("orders by priority, submission time and ID and holds a single slot", async () => {
    const queue = makeQueue();
    submit(queue, "z", 100, 50);
    submit(queue, "b", 101, 50);
    submit(queue, "a", 101, 50);
    submit(queue, "first", 102, 100);
    for (const expected of ["first", "z", "a", "b"]) {
      expect(await wait(queue, "unrelated")).toMatchObject({
        taskId: expected,
        state: "succeeded",
      });
    }
    expect(await wait(queue, "unrelated")).toBeUndefined();
    submit(queue, "new", 101);
    submit(queue, "other", 101);
    expect(queue.claimNext("fake-attempt", 150)?.taskId).toBe("new");
    expect(queue.claimNext("duplicate-attempt", 150)).toBeUndefined();
  });

  it("enforces immutable dependency edges and idempotent submissions", async () => {
    const queue = makeQueue();
    expect(queue.addDraft(draft("a", 50, ["b"]))).toEqual({
      ok: false,
      code: "INVALID_INPUT",
    });
    expect(queue.addDraft(draft("b", 50, ["a"]))).toEqual({
      ok: false,
      code: "INVALID_INPUT",
    });
    submit(queue, "root", 100);
    submit(queue, "dependent", 101, 100, ["root"]);
    expect(queue.addDraft(draft("root", 99))).toEqual({
      ok: false,
      code: "CONFLICT",
    });
    expect(queue.submit("root", "different", 105)).toMatchObject({
      ok: true,
      value: { id: "run-root" },
    });
    expect((await wait(queue, "run-dependent"))?.id).toBe("run-root");
    expect((await wait(queue, "run-dependent"))?.id).toBe("run-dependent");
  });

  it("blocks dependents when the provider candidate fails independent verification", async () => {
    const queue = makeQueue();
    submit(queue, "root", 100);
    submit(queue, "dep", 101, 100, ["root"]);
    expect(
      await wait(queue, "run-root", undefined, {
        ...adapters,
        async verify(digest) {
          return [
            { checkId: "test", outcome: "failed", candidateDigest: digest },
          ];
        },
      }),
    ).toMatchObject({
      id: "run-root",
      state: "failed",
      reason: "CHECK_FAILED",
    });
    expect(await wait(queue, "run-dep")).toBeUndefined();
    expect(queue.status("run-dep")).toMatchObject({
      state: "blocked",
      reason: "DEPENDENCY_FAILED",
    });
  });

  it("honors a stop signal for the waiting run only", async () => {
    const queue = makeQueue();
    submit(queue, "other", 100);
    submit(queue, "mine", 101);
    const controller = new AbortController();
    controller.abort();
    expect(await wait(queue, "run-mine", controller.signal)).toMatchObject({
      id: "run-other",
      state: "succeeded",
    });
    expect(await wait(queue, "run-mine", controller.signal)).toMatchObject({
      id: "run-mine",
      state: "canceled",
    });
  });

  it("quarantines the slot if an adapter rejects without an accountable outcome", async () => {
    const queue = makeQueue();
    submit(queue, "root", 100);
    submit(queue, "next", 101);
    expect(
      await wait(queue, "run-root", undefined, {
        ...adapters,
        produce() {
          return Promise.reject(new Error("private"));
        },
      }),
    ).toMatchObject({ state: "blocked", reason: "EXECUTION_UNCERTAIN" });
    expect(queue.claimNext("next-attempt", 160)).toBeUndefined();
  });
});
