import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
import { fixtureAdapter } from "@nightshift/providers";
import type { SqliteStore } from "@nightshift/storage";
import { demoPolicy, offlineBudget, openState } from "./state.js";
import {
  InMemoryQueue,
  renderReportMarkdown,
  workOnce,
  workOwnedFixture,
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

const scenario = fixtureAdapter();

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
    .option("--state <directory>", "Use a private local state directory")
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
  async function state<T>(
    use: (store: SqliteStore) => T | Promise<T>,
  ): Promise<T> {
    const store = openState(program.opts<{ state?: string }>().state);
    try {
      return await use(store);
    } finally {
      store.close();
    }
  }

  async function drive(store: SqliteStore, id: string): Promise<void> {
    for (let handled = 0; handled < 32; handled++) {
      const run = store.status(id);
      if (!run) {
        error(2, "NOT_FOUND", "Run not found.");
        return;
      }
      if (signal.aborted && run.state === "queued") {
        store.action(id, {
          type: "stop",
          expectedVersion: run.version,
          nowMs: Date.now(),
        });
        continue;
      }
      if (run.state !== "queued") {
        print(
          { runId: id, state: run.state, simulation: true, persisted: true },
          `Synthetic run ${id} · ${run.state}`,
        );
        code = exitForState(run.state);
        return;
      }
      const worked = await workOwnedFixture(store, id, signal);
      if (!worked.ok) {
        error(
          7,
          "CONFLICT",
          "Run is queued or quarantined. Inspect its status before resuming.",
        );
        return;
      }
    }
    error(
      7,
      "CONFLICT",
      "Foreground processing limit reached. Inspect the queued run.",
    );
  }

  const blocked = () =>
    error(
      3,
      "CAPABILITY_BLOCKED",
      "This operation is unavailable at the current CLI milestone.",
    );
  program
    .command("doctor")
    .description("Inspect local capabilities")
    .action(() =>
      print(
        {
          node: process.version,
          simulation: true,
          durableState: true,
          blockedCapabilities: ["real-repository-execution", "live-providers"],
        },
        `Node ${process.version}. Offline synthetic execution is supported. Real repositories and live providers require capability preflight. Run init --demo to prepare and check local state.`,
      ),
    );
  program
    .command("init")
    .option("--demo", "Print the offline simulation task")
    .action((options: { demo?: boolean }) => {
      return state(async (store) => {
        if (!options.demo) {
          print({ initialized: true }, "NightShift state initialized.");
          return;
        }
        const result = store.enrollFixture("demo", demoPolicy);
        if (
          !result.ok &&
          (result.code !== "CONFLICT" ||
            !store.projects().some((project) => project.id === "demo"))
        ) {
          error(3, "POLICY_DENIED", "Demo enrollment was rejected.");
          return;
        }
        const taskPath = join(store.stateDirectory, "demo-task.json");
        try {
          await writeFile(
            taskPath,
            JSON.stringify(simulationTask, null, 2) + "\n",
            { flag: "wx", mode: 0o600 },
          );
        } catch (cause) {
          if (
            !cause ||
            typeof cause !== "object" ||
            !("code" in cause) ||
            cause.code !== "EEXIST"
          )
            throw cause;
        }
        print(
          { simulation: true, task: simulationTask, taskPath },
          `Synthetic demo enrolled. Task file is ${taskPath}`,
        );
      });
    });
  program
    .command("run [file]")
    .option("--simulate", "Run a process-local scripted scenario")
    .option("--queue-only", "Persist without starting an attempt")
    .action(
      async (
        file: string | undefined,
        options: { simulate?: boolean; queueOnly?: boolean },
      ) => {
        if (!options.simulate && file === undefined) {
          error(
            2,
            "INVALID_INPUT",
            "Provide a task file, or use --simulate to preview the built-in scenario.",
          );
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
        if (!options.simulate) {
          return state(async (store) => {
            const queued = store.submit(
              task,
              randomUUID(),
              Date.now(),
              offlineBudget,
            );
            if (!queued.ok) {
              error(
                queued.code === "CONFLICT" ? 7 : 3,
                queued.code === "CONFLICT" || queued.code === "STORE_BUSY"
                  ? queued.code
                  : "POLICY_DENIED",
                "Could not queue the task.",
              );
              return;
            }
            const run = queued.value;
            if (!options.queueOnly) return drive(store, run.id);
            print(
              {
                runId: run.id,
                state: run.state,
                simulation: true,
                persisted: true,
              },
              `Saved synthetic run ${run.id} · ${run.state}.`,
            );
          });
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

  program.command("status <run-id>").action((id: string) =>
    state((store) => {
      const run = store.status(id);
      if (!run) {
        error(2, "NOT_FOUND", "Run not found.");
        return;
      }
      print({ run, simulation: true }, `${run.id} · ${run.state}`);
    }),
  );
  for (const name of ["pause", "stop", "resume"] as const) {
    program.command(`${name} <run-id>`).action((id: string) =>
      state(async (store) => {
        const run = store.status(id);
        if (!run) {
          error(2, "NOT_FOUND", "Run not found.");
          return;
        }
        const transition = { expectedVersion: run.version, nowMs: Date.now() };
        const next = store.action(
          id,
          name === "resume"
            ? {
                ...transition,
                type: name,
                policyRevision: run.policy.revision,
                previousWorkResolved: true,
              }
            : { ...transition, type: name },
        );
        if (!next.ok) {
          error(
            7,
            "CONFLICT",
            "The run cannot change state. Inspect its status before retrying.",
          );
          return;
        }
        if (name === "resume" && next.value.state === "queued")
          return drive(store, id);
        print(
          { run: next.value, simulation: true },
          `${id} · ${next.value.state}`,
        );
      }),
    );
  }
  program.command("report <run-id>").action((id: string) =>
    state((store) => {
      const report = store.report(id);
      if (!report) {
        error(2, "NOT_FOUND", "Run not found.");
        return;
      }
      if (program.opts<{ json?: boolean }>().json) print(report, "");
      else output.writeOut(renderReportMarkdown(report));
    }),
  );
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
    if (cause instanceof Error && cause.message === "STATE_DIRECTORY_UNSAFE") {
      error(
        3,
        "POLICY_DENIED",
        'The state directory or one of its parents has unsafe ownership or permissions. Choose a private local state directory with NIGHTSHIFT_STATE_DIR="$HOME/.nightshift" npm start.',
      );
    } else {
      error(1, "INTERNAL", "The command failed unexpectedly.");
    }
    return code;
  }
}
