import { fork, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { watch } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath, URL } from "node:url";
import { createServer } from "vite";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const packageNames = ["contracts", "core", "providers", "runtime", "storage"];
const workspaceNames = [...packageNames, "cli", "server"];
const workspacePaths = [
  ...packageNames.map((name) => `packages/${name}`),
  "apps/cli",
  "apps/server",
];
const cacheFile = "apps/server/dist/.dev-build";
const build = [
  "run",
  "build",
  ...workspaceNames.flatMap((name) => ["--workspace", `@nightshift/${name}`]),
];
const npmPath = process.env.npm_execpath;
if (!npmPath) throw new Error("Start the workspace with npm run dev.");

const session = {
  token: randomBytes(32).toString("base64url"),
  expiresAt: Date.now() + 8 * 60 * 60 * 1000,
};
let backend;
let frontend;
let timer;
let stopping = false;
let activeBuild;
let rebuildPending = false;
const watchers = [];

async function run(entry, args) {
  const child = spawn(process.execPath, [entry, ...args], {
    cwd,
    stdio: "inherit",
  });
  const [code] = await once(child, "exit");
  return code === 0;
}

async function fingerprint(files) {
  const hash = createHash("sha256").update(process.version);
  for (const file of files.sort()) {
    const content = await readFile(cwd + file);
    hash.update(`${file}\0${content.length}\0`).update(content);
  }
  return hash.digest("hex");
}

async function backendFiles() {
  const inputs = ["package.json", "package-lock.json", "tsconfig.base.json"];
  const outputs = [];
  for (const workspace of workspacePaths) {
    inputs.push(`${workspace}/package.json`, `${workspace}/tsconfig.json`);
    const source = await readdir(`${cwd}${workspace}/src`, { recursive: true });
    for (const name of source.filter((file) => file.endsWith(".ts"))) {
      inputs.push(`${workspace}/src/${name}`);
      if (name.endsWith(".d.ts")) continue;
      const stem = `${workspace}/dist/${name.slice(0, -3)}`;
      outputs.push(`${stem}.js`, `${stem}.d.ts`);
    }
  }
  return { inputs, outputs };
}

async function buildBackend() {
  const { inputs, outputs } = await backendFiles();
  const inputHash = await fingerprint(inputs);
  try {
    const recorded = await readFile(cwd + cacheFile, "utf8");
    if (recorded === `${inputHash}:${await fingerprint(outputs)}`) return true;
  } catch (cause) {
    if (cause.code !== "ENOENT") throw cause;
  }
  if (!(await run(npmPath, build))) return false;
  const current = await backendFiles();
  if ((await fingerprint(current.inputs)) !== inputHash) return false;
  await writeFile(
    cwd + cacheFile,
    `${inputHash}:${await fingerprint(current.outputs)}`,
  );
  return true;
}

async function stopBackend() {
  if (!backend || backend.exitCode !== null || backend.signalCode !== null)
    return;
  const exited = once(backend, "exit");
  backend.kill("SIGTERM");
  await exited;
}

function startBackend() {
  backend = fork("apps/server/dist/index.js", ["--dev"], {
    cwd,
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  backend.on("error", () => {
    if (!stopping)
      process.stderr.write("The development API process could not start.\n");
  });
  backend.send(session);
}

function rebuild() {
  if (stopping) return;
  rebuildPending = true;
  if (activeBuild) return;
  activeBuild = (async () => {
    while (rebuildPending && !stopping) {
      rebuildPending = false;
      if (!(await buildBackend())) {
        process.stderr.write("Backend build failed. Save a fix to retry.\n");
        continue;
      }
      if (stopping) return;
      await stopBackend();
      if (!stopping) startBackend();
    }
  })()
    .catch(() => {
      process.stderr.write("The development backend could not restart.\n");
    })
    .finally(() => {
      activeBuild = undefined;
    });
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  for (const watcher of watchers) watcher.close();
  await activeBuild;
  await stopBackend();
  await frontend?.close();
}

try {
  if (
    !(await buildBackend()) ||
    !(await run("apps/cli/dist/index.js", ["init", "--demo"]))
  ) {
    process.exitCode = 1;
  } else {
    frontend = await createServer({
      root: fileURLToPath(new URL(".", import.meta.url)),
    });
    await frontend.listen();
    startBackend();
    const sourceDirectories = workspacePaths.map((name) => `${cwd}${name}/src`);
    for (const directory of sourceDirectories) {
      watchers.push(
        watch(directory, { recursive: true }, (_event, filename) => {
          if (filename && !filename.endsWith(".ts")) return;
          clearTimeout(timer);
          timer = setTimeout(rebuild, 150);
        }),
      );
    }
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
  }
} catch {
  await shutdown();
  process.stderr.write("The development workspace could not start.\n");
  process.exitCode = 1;
}
