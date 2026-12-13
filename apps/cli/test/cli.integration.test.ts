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

it("shows the process-local demo and keeps durable work blocked", async () => {
  expect(await run(["--help"])).toMatchObject({
    exitCode: 0,
    stdout: expect.stringContaining("run"),
  });
  expect(await run(["run"])).toMatchObject({
    exitCode: 3,
    stderr: expect.stringContaining("Durable state is unavailable"),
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
