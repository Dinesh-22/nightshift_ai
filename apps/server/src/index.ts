import { randomBytes, randomUUID } from "node:crypto";
import { access, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SqliteStore } from "@nightshift/storage";
import { buildServer } from "./app.js";
import { origin } from "./security.js";

async function main() {
  const stateDirectory =
    process.env.NIGHTSHIFT_STATE_DIR ??
    join(
      process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"),
      "nightshift",
    );
  const store = new SqliteStore(stateDirectory);
  const path = join(store.stateDirectory, `session-${randomUUID()}.token`);
  const token = randomBytes(32).toString("base64url");
  let server: Awaited<ReturnType<typeof buildServer>> | undefined;
  try {
    await writeFile(path, token + "\n", { flag: "wx", mode: 0o600 });
    const root = fileURLToPath(new URL("../../web/dist/", import.meta.url));
    const webRoot = await access(join(root, "index.html")).then(
      () => root,
      () => undefined,
    );
    server = await buildServer({
      store,
      session: { token, expiresAt: Date.now() + 8 * 60 * 60 * 1000 },
      execute: true,
      ...(webRoot === undefined ? {} : { webRoot }),
    });
    await server.listen({ host: "127.0.0.1", port: 4317 });
    process.stdout.write(
      `NightShift is listening at ${origin}\nSession file ${path}\n`,
    );
    await new Promise<void>((resolve) => {
      const stop = () => {
        process.removeListener("SIGINT", stop);
        process.removeListener("SIGTERM", stop);
        resolve();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
  } finally {
    try {
      await server?.close();
    } finally {
      store.close();
      try {
        await unlink(path);
      } catch (cause) {
        if (
          !cause ||
          typeof cause !== "object" ||
          !("code" in cause) ||
          cause.code !== "ENOENT"
        )
          process.stderr.write("Could not remove the local session file.\n");
        process.exitCode = 1;
      }
    }
  }
}

try {
  await main();
} catch {
  process.stderr.write(
    "The local service could not start or shut down cleanly. Check the state directory and local port 4317.\n",
  );
  process.exitCode = 1;
}
