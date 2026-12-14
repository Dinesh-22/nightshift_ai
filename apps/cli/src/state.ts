import { homedir } from "node:os";
import { join } from "node:path";
import { SqliteStore } from "@nightshift/storage";

export function openState(directory?: string): SqliteStore {
  const base = process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
  return new SqliteStore(
    directory ?? process.env.NIGHTSHIFT_STATE_DIR ?? join(base, "nightshift"),
  );
}

export const demoPolicy = {
  run: {
    revision: 1,
    maxAttempts: 2,
    runTimeoutMs: 120_000,
    attemptTimeoutMs: 60_000,
  },
  profile: "offline",
  operations: ["fixture.fix-sum"],
  checks: ["sum.regression"],
} as const;

export const offlineBudget = {
  mode: { kind: "offline" },
  maxCloud: 0,
  maxPremium: 0,
} as const;
