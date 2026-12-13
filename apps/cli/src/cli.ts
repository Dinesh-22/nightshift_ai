import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { Command, CommanderError } from "commander";
import {
  decodeTask,
  MAX_JSON_BYTES,
  taskV1,
  type ErrorV1,
  type TaskV1,
} from "@nightshift/contracts";
import type { RunState } from "@nightshift/core";
import {
  InMemoryQueue,
  workOnce,
  type SimulationAdapters,
} from "@nightshift/runtime";

interface Output {
  writeOut(text: string): void;
  writeErr(text: string): void;
}

const simulationTask = taskV1.parse({
  schemaVersion: 1,
  id: "sum-fix",
  projectId: "demo",
  operation: "fixture.fix-sum",
  title: "Correct integer addition",
  acceptance: ["sum.regression"],
  timeoutMs: 60_000,
  policyProfile: "offline",
});

const scenario: SimulationAdapters = {
  async produce() {
    return { outcome: "candidate", candidateDigest: "scripted-demo-candidate" };
  },
  async verify(digest, checks) {
    return checks.map((checkId) => ({
      checkId,
      candidateDigest: digest,
      outcome: digest === "scripted-demo-candidate" ? "passed" : "failed",
    }));
  },
};

async function readTask(path: string): Promise<TaskV1 | undefined> {
  try {
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_JSON_BYTES) return;
      const input = Buffer.alloc(MAX_JSON_BYTES + 1);
      let length = 0;
      while (length < input.length) {
        const { bytesRead } = await handle.read(
          input,
          length,
          input.length - length,
          length,
        );
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      const result = decodeTask(input.subarray(0, length));
      return result.ok ? result.value : undefined;
    } finally {
      await handle.close();
    }
  } catch {
    return;
  }
}

export function exitForState(state: RunState): number {
  switch (state) {
    case "succeeded":
      return 0;
    case "failed":
      return 4;
    case "canceled":
      return 5;
    case "timed_out":
      return 6;
    case "blocked":
      return 3;
    case "paused":
    case "queued":
    case "running":
    case "verifying":
      return 7;
  }
}

export async function runCli(
  args: readonly string[],
  output: Output,
  signal: AbortSignal,
): Promise<number> {
  let code = 0;
  const program = new Command("nightshift")
    .description("Local task orchestration")
    .option("--json", "Emit versioned JSON")
    .configureOutput({
      ...output,
      outputError: () =>
        error(
          2,
          "INVALID_INPUT",
          "Invalid command arguments. See nightshift --help.",
        ),
    })
    .exitOverride();

  const print = (data: object, message: string) =>
    output.writeOut(
      program.opts<{ json?: boolean }>().json
        ? JSON.stringify({ schemaVersion: 1, ...data }) + "\n"
        : message + "\n",
    );
  function error(
    exitCode: number,
    reason: ErrorV1["error"]["code"],
    message: string,
  ): void {
    code = exitCode;
    output.writeErr(
      program.opts<{ json?: boolean }>().json
        ? JSON.stringify({
            schemaVersion: 1,
            error: {
              code: reason,
              message,
              correlationId: randomUUID(),
              classification:
                exitCode === 3
                  ? "policy_blocked"
                  : exitCode === 7
                    ? "uncertain"
                    : "permanent",
            },
          }) + "\n"
        : message + "\n",
    );
  }
  const blocked = () =>
    error(
      3,
      "CAPABILITY_BLOCKED",
      "Durable state is unavailable. Run the offline simulation with nightshift run --simulate.",
    );
  program
    .command("doctor")
    .description("Inspect local capabilities")
    .action(() =>
      print(
        { node: process.version, simulation: true, durableState: false },
        `Node ${process.version}. Offline simulation available. Durable state unavailable.`,
      ),
    );
  program
    .command("init")
    .option("--demo", "Print the offline simulation task")
    .action((options: { demo?: boolean }) => {
      if (!options.demo) {
        blocked();
        return;
      }
      print(
        { task: simulationTask },
        "Use nightshift run --simulate to run the built-in scenario.",
      );
    });
  program
    .command("run [file]")
    .option("--simulate", "Run a process-local scripted scenario")
    .action(
      async (file: string | undefined, options: { simulate?: boolean }) => {
        if (!options.simulate) {
          blocked();
          return;
        }
        const task = file === undefined ? simulationTask : await readTask(file);
        if (!task) {
          error(
            2,
            "INVALID_INPUT",
            "Provide a readable, valid NightShift task file.",
          );
          return;
        }
        const queue = new InMemoryQueue();
        queue.enroll({
          id: "demo",
          enabled: true,
          operations: ["fixture.fix-sum"],
          checks: ["sum.regression"],
          profile: "offline",
          policy: {
            revision: 1,
            maxAttempts: 1,
            runTimeoutMs: 60_000,
            attemptTimeoutMs: 60_000,
          },
        });
        const draft = queue.addDraft(task);
        if (!draft.ok) {
          error(
            3,
            draft.code,
            "Only the approved offline scenario can run in simulation.",
          );
          return;
        }
        const id = randomUUID();
        const run = queue.submit(task.id, id, Date.now());
        if (!run.ok) {
          error(7, run.code, "Could not submit the scenario.");
          return;
        }
        const result = await workOnce(
          queue,
          { next: randomUUID },
          {
            utcMs: Date.now,
            monotonicMs: () => performance.now(),
          },
          scenario,
          { runId: id, signal },
        );
        if (!result) {
          error(7, "CONFLICT", "No simulation attempt was available.");
          return;
        }
        print(
          {
            simulation: true,
            persisted: false,
            runId: id,
            state: result.state,
          },
          `Offline simulation · ${result.state} · ${id}`,
        );
        code = exitForState(result.state);
      },
    );

  for (const name of ["status", "pause", "stop", "resume", "report"]) {
    program.command(`${name} <run-id>`).action(blocked);
  }
  const project = program
    .command("project")
    .description("Manage enrolled projects");
  project
    .command("add <id> <root>")
    .requiredOption("--policy <file>")
    .action(blocked);
  project.command("list").action(blocked);
  const task = program.command("task").description("Manage task drafts");
  task.command("add <file>").action(blocked);
  task.command("list").action(blocked);

  try {
    await program.parseAsync([...args], { from: "user" });
    return code;
  } catch (cause) {
    if (cause instanceof CommanderError) return cause.exitCode === 0 ? 0 : 2;
    error(1, "INTERNAL", "The command failed unexpectedly.");
    return code;
  }
}
