#!/usr/bin/env node
import { runCli } from "./cli.js";

const controller = new AbortController();
const stop = () => controller.abort();
process.once("SIGINT", stop);
try {
  process.exitCode = await runCli(
    process.argv.slice(2),
    {
      writeOut: (text) => {
        process.stdout.write(text);
      },
      writeErr: (text) => {
        process.stderr.write(text);
      },
    },
    controller.signal,
  );
} finally {
  process.removeListener("SIGINT", stop);
}
