import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, mkdtemp, open, writeFile } from "node:fs/promises";
import { join } from "node:path";

const operationFile = "operation.txt";
const fixed = "add\n";
const base = "subtract\n";

export class FixtureError extends Error {
  constructor(
    readonly code: "FIXTURE_FAILED" | "STOPPED" | "OWNERSHIP_UNCERTAIN",
  ) {
    super(code);
  }
}

function existsGroup(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (cause) {
    return !(
      cause &&
      typeof cause === "object" &&
      "code" in cause &&
      cause.code === "ESRCH"
    );
  }
}

function git(
  args: readonly string[],
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new FixtureError("STOPPED"));
      return;
    }
    const child = spawn(
      "/usr/bin/git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "protocol.allow=never",
        "-c",
        "user.name=NightShift Fixture",
        "-c",
        "user.email=fixture@nightshift.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      {
        cwd,
        shell: false,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "C",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_TERMINAL_PROMPT: "0",
        },
      },
    );
    let overLimit = false;
    let stopped = false;
    let seen = 0;
    const output: Buffer[] = [];
    let grace: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(stop, 5000);
    function stop(): void {
      if (stopped) return;
      stopped = true;
      if (child.pid === undefined) return;
      const group = child.pid;
      try {
        process.kill(-group, "SIGTERM");
      } catch {
        /* close checks whether the group remains */
      }
      grace = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            process.kill(-group, "SIGKILL");
          } catch {
            /* close checks ownership uncertainty */
          }
        }
      }, 250);
    }
    function cleanup(): void {
      clearTimeout(deadline);
      clearTimeout(grace);
      signal.removeEventListener("abort", stop);
    }
    function receive(data: Buffer, keep: boolean) {
      seen += data.length;
      if (seen > 65_536) {
        overLimit = true;
        stop();
      } else if (keep) output.push(data);
    }
    child.stdout.on("data", (data: Buffer) => receive(data, true));
    child.stderr.on("data", (data: Buffer) => receive(data, false));
    child.once("error", () => {
      cleanup();
      reject(
        new FixtureError(
          child.pid === undefined ? "FIXTURE_FAILED" : "OWNERSHIP_UNCERTAIN",
        ),
      );
    });
    child.once("close", (code) => {
      cleanup();
      if (child.pid !== undefined && existsGroup(child.pid))
        reject(new FixtureError("OWNERSHIP_UNCERTAIN"));
      else if (overLimit) reject(new FixtureError("FIXTURE_FAILED"));
      else if (stopped)
        reject(new FixtureError(signal.aborted ? "STOPPED" : "FIXTURE_FAILED"));
      else if (code !== 0) reject(new FixtureError("FIXTURE_FAILED"));
      else resolve(Buffer.concat(output).toString("utf8").trim());
    });
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
  });
}

function hash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

async function readOwned(path: string): Promise<string> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > 32)
      throw new FixtureError("FIXTURE_FAILED");
    const bytes = Buffer.alloc(33);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead > 32) throw new FixtureError("FIXTURE_FAILED");
    return bytes.subarray(0, bytesRead).toString("utf8");
  } finally {
    await file.close();
  }
}

function regression(operation: string): boolean {
  if (operation !== fixed && operation !== base)
    throw new FixtureError("FIXTURE_FAILED");
  const examples = [
    { a: 2, b: 3, expected: 5 },
    { a: -2, b: 4, expected: 2 },
    { a: 0, b: 0, expected: 0 },
  ];
  return examples.every(
    ({ a, b, expected }) => (operation === fixed ? a + b : a - b) === expected,
  );
}

export interface FixtureCandidate {
  readonly baseOid: string;
  readonly candidateDigest: string;
  readonly path: string;
  readonly projectDirectory: string;
  readonly worktree: string;
}

export async function makeFixtureCandidate(
  stateDirectory: string,
  signal: AbortSignal,
): Promise<FixtureCandidate> {
  const scratch = await mkdtemp(join(stateDirectory, "fixture-"));
  const projectDirectory = join(scratch, "base");
  const worktree = join(scratch, "candidate");
  await mkdir(projectDirectory, { mode: 0o700 });
  await git(
    ["init", "--quiet", "--initial-branch=fixture", "--template="],
    projectDirectory,
    signal,
  );
  await writeFile(join(projectDirectory, operationFile), base, {
    flag: "wx",
    mode: 0o600,
  });
  await git(["add", "--", operationFile], projectDirectory, signal);
  await git(
    ["commit", "--quiet", "--no-verify", "-m", "Synthetic baseline"],
    projectDirectory,
    signal,
  );
  const baseOid = await git(
    ["rev-parse", "--verify", "HEAD"],
    projectDirectory,
    signal,
  );
  if (!/^[0-9a-f]{40}$/.test(baseOid)) throw new FixtureError("FIXTURE_FAILED");
  await git(
    [
      "worktree",
      "add",
      "--quiet",
      "-b",
      "nightshift-fixture",
      worktree,
      baseOid,
    ],
    projectDirectory,
    signal,
  );
  const path = join(worktree, operationFile);
  if ((await readOwned(path)) !== base)
    throw new FixtureError("FIXTURE_FAILED");
  await writeFile(path, fixed, {
    flag: constants.O_WRONLY | constants.O_TRUNC | constants.O_NOFOLLOW,
  });
  return {
    baseOid,
    candidateDigest: hash(fixed),
    path,
    projectDirectory,
    worktree,
  };
}

export async function verifyFixture(
  candidate: FixtureCandidate,
  signal: AbortSignal,
): Promise<boolean> {
  const before = await readOwned(
    join(candidate.projectDirectory, operationFile),
  );
  const after = await readOwned(candidate.path);
  const paths = await git(
    ["status", "--porcelain=v1", "--untracked-files=all"],
    candidate.worktree,
    signal,
  );
  const original = await git(
    ["status", "--porcelain=v1", "--untracked-files=all"],
    candidate.projectDirectory,
    signal,
  );
  return (
    before === base &&
    !regression(before) &&
    regression(after) &&
    paths === "M operation.txt" &&
    original === "" &&
    hash(after) === candidate.candidateDigest
  );
}
