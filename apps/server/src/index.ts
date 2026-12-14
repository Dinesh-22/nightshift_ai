import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SqliteStore } from "@nightshift/storage";
import { z } from "zod";
import { buildServer } from "./app.js";
import { devOrigin, origin } from "./security.js";

async function main() {
  const development = process.argv.includes("--dev");
  const session = development
    ? z
        .object({
          token: z.string().regex(/^[\w-]{43}$/),
          expiresAt: z.number().int().positive(),
        })
        .parse(
          (
            await once(process, "message", {
              signal: AbortSignal.timeout(5000),
            })
          )[0],
        )
    : {
        token: randomBytes(32).toString("base64url"),
        expiresAt: Date.now() + 8 * 60 * 60 * 1000,
      };
  const stateDirectory =
    process.env.NIGHTSHIFT_STATE_DIR ??
    join(
      process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"),
      "nightshift",
    );
  const store = new SqliteStore(stateDirectory);
  const path = join(store.stateDirectory, `session-${randomUUID()}.token`);
  const browserOrigin = development ? devOrigin : origin;
  let server: Awaited<ReturnType<typeof buildServer>> | undefined;
  try {
    await writeFile(path, session.token + "\n", { flag: "wx", mode: 0o600 });
    const root = fileURLToPath(new URL("../../web/dist/", import.meta.url));
    const webRoot = await access(join(root, "index.html")).then(
      () => root,
      () => undefined,
    );
    server = await buildServer({
      store,
      session,
      execute: true,
      browserOrigin,
      ...(development || webRoot === undefined ? {} : { webRoot }),
    });
    await server.listen({ host: "127.0.0.1", port: development ? 4318 : 4317 });
    process.stdout.write(
      `NightShift is listening at ${browserOrigin}\nSession file ${path}\n`,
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
    "The local service could not start or shut down cleanly. Check the state directory and whether the local API port is in use.\n",
  );
  process.exitCode = 1;
}
