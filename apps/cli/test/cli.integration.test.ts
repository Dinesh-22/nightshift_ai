import { expect, it } from "vitest";
import { exitForState, runCli } from "../src/cli.js";

async function run(
  args: readonly string[],
  signal = new AbortController().signal,
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runCli(
    args,
    {
      writeOut: (text) => {
        stdout.push(text);
      },
      writeErr: (text) => {
        stderr.push(text);
      },
    },
    signal,
  );
  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

it("shows the process-local demo and requires an input for durable submission", async () => {
  expect(await run(["--help"])).toMatchObject({
    exitCode: 0,
    stdout: expect.stringContaining("run"),
  });
  expect(await run(["run"])).toMatchObject({
    exitCode: 2,
    stderr: expect.stringContaining("Provide a task file"),
  });
  const demo = await run(["--json", "run", "--simulate"]);
  expect(demo).toMatchObject({ exitCode: 0, stderr: "" });
  expect(JSON.parse(demo.stdout)).toMatchObject({
    schemaVersion: 1,
    simulation: true,
    persisted: false,
    state: "succeeded",
  });
});

it("maps canceled, invalid and failed outcomes to stable exit codes", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await run(["run", "--simulate"], controller.signal)).toMatchObject({
    exitCode: 5,
  });
  expect(await run(["run", "--simulate", "missing-file.json"])).toMatchObject({
    exitCode: 2,
  });
  expect(exitForState("failed")).toBe(4);
  expect(exitForState("timed_out")).toBe(6);
  expect(exitForState("blocked")).toBe(3);
  expect(exitForState("verifying")).toBe(7);
});

it("persists synthetic submissions across foreground CLI invocations", async () => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const state = await mkdtemp(join(tmpdir(), "nightshift-cli-"));
  try {
    const prefix = ["--json", "--state", state];
    const init = await run([...prefix, "init", "--demo"]);
    expect(init.exitCode).toBe(0);
    const demo = JSON.parse(init.stdout);
    const taskFile = join(state, "task.json");
    await writeFile(taskFile, JSON.stringify(demo.task), { mode: 0o600 });
    const submission = await run([...prefix, "run", "--queue-only", taskFile]);
    expect(submission.exitCode).toBe(0);
    const queued = JSON.parse(submission.stdout);
    expect(queued).toMatchObject({
      state: "queued",
      persisted: true,
      simulation: true,
    });
    const status = await run([...prefix, "status", queued.runId]);
    expect(JSON.parse(status.stdout)).toMatchObject({
      run: { id: queued.runId, state: "queued" },
    });
    expect((await run([...prefix, "stop", queued.runId])).exitCode).toBe(0);
    const stopped = await run([...prefix, "status", queued.runId]);
    expect(JSON.parse(stopped.stdout)).toMatchObject({
      run: { id: queued.runId, state: "canceled" },
    });
  } finally {
    await rm(state, { recursive: true, force: true });
  }
});

it("explains how to choose a private directory when state permissions are unsafe", async () => {
  const { chmod, mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const parent = await mkdtemp(join(tmpdir(), "nightshift-unsafe-state-"));
  try {
    await chmod(parent, 0o770);
    expect(
      await run(["--state", join(parent, "state"), "init", "--demo"]),
    ).toMatchObject({
      exitCode: 3,
      stderr: expect.stringContaining("NIGHTSHIFT_STATE_DIR"),
    });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

it("runs the durable Git fixture and reconstructs the same report", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const state = await mkdtemp(join(tmpdir(), "nightshift-cli-"));
  try {
    const prefix = ["--json", "--state", state];
    const init = await run([...prefix, "init", "--demo"]);
    const input = JSON.parse(init.stdout);
    const executed = await run([...prefix, "run", input.taskPath]);
    expect(executed.exitCode).toBe(0);
    const result = JSON.parse(executed.stdout);
    expect(result).toMatchObject({
      state: "succeeded",
      simulation: true,
      persisted: true,
    });
    const report = await run([...prefix, "report", result.runId]);
    expect(JSON.parse(report.stdout)).toMatchObject({
      changes: [{ path: "operation.txt" }],
      checks: [{ check_id: "sum.regression", outcome: "passed" }],
    });
    expect(await run([...prefix, "report", result.runId])).toEqual(report);
  } finally {
    await rm(state, { recursive: true, force: true });
  }
});
