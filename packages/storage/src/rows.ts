import { z } from "zod";
import { taskV1 } from "@nightshift/contracts";
import type { Run, RunPolicy } from "@nightshift/core";

const uint = z.number().int().safe().nonnegative();
export const runPolicy = z.strictObject({
  revision: uint.min(1),
  runTimeoutMs: uint.min(1),
  attemptTimeoutMs: uint.min(1),
  maxAttempts: uint.min(1).max(3),
});
export const runSnapshot: z.ZodType<Run> = z.strictObject({
  id: z.string(),
  taskId: z.string(),
  version: uint.min(1),
  state: z.enum([
    "queued",
    "running",
    "verifying",
    "paused",
    "blocked",
    "canceled",
    "timed_out",
    "failed",
    "succeeded",
  ]),
  policy: runPolicy,
  requiredChecks: z.array(z.string()).min(1),
  attemptCount: uint.max(3),
  greatestFence: uint,
  attempt: z
    .strictObject({
      id: z.string(),
      ordinal: uint.min(1),
      fence: uint.min(1),
      deadlineMs: uint,
      candidateDigest: z.string().nullable(),
    })
    .nullable(),
  stopIntentMs: uint.nullable(),
  pauseRequested: z.boolean(),
  submittedAtMs: uint,
  updatedAtMs: uint,
  deadlineMs: uint.nullable(),
  finishedAtMs: uint.nullable(),
  reason: z
    .enum([
      "POLICY_DENIED",
      "DEPENDENCY_FAILED",
      "EXECUTION_UNCERTAIN",
      "STOP_REQUESTED",
      "DEADLINE_EXCEEDED",
      "CHECK_FAILED",
      "EXECUTION_FAILED",
    ])
    .nullable(),
});
export const projectPolicy = z.strictObject({
  run: runPolicy,
  profile: z.string(),
  checks: z.array(z.string()),
  operations: z.array(z.string()),
});
export type ProjectPolicy = {
  run: RunPolicy;
  profile: string;
  checks: readonly string[];
  operations: readonly string[];
};
export const workerRow = z.object({
  run_id: z.string().nullable(),
  owner_id: z.string().nullable(),
  generation: uint,
  heartbeat_at: uint,
  expires_at: uint,
  recovering: z.union([z.literal(0), z.literal(1)]),
});
export const projectRow = z.object({
  id: z.string(),
  enabled: z.union([z.literal(0), z.literal(1)]),
  active_revision: uint,
  snapshot: z.string(),
});
export const storedRun = z.object({
  snapshot: z.string(),
  last_seq: uint.min(1),
});
export const taskRow = z.object({ spec: z.string(), digest: z.string() });

export function decode<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("STORE_CORRUPT");
  return result.data;
}

export function decodeJson<T>(schema: z.ZodType<T>, value: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("STORE_CORRUPT");
  }
  return decode(schema, parsed);
}

export function decodeTaskRow(row: unknown) {
  return decodeJson(taskV1, decode(taskRow, row).spec);
}

import type { BudgetLedger } from "@nightshift/core";

const usageSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("not_applicable") }),
  z.strictObject({ kind: z.literal("unknown") }),
  z.strictObject({ kind: z.literal("measured"), microUsd: uint }),
  z.strictObject({ kind: z.literal("estimated"), microUsd: uint }),
]);
export const budgetSnapshot: z.ZodType<BudgetLedger> = z.strictObject({
  policy: z.strictObject({
    maxCloud: uint,
    maxPremium: uint,
    mode: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("offline") }),
      z.strictObject({ kind: z.literal("subscription") }),
      z.strictObject({ kind: z.literal("api_best_effort") }),
      z.strictObject({ kind: z.literal("api_strict"), limitMicroUsd: uint }),
    ]),
  }),
  entries: z.array(
    z.strictObject({
      requestId: z.string(),
      route: z.enum(["deterministic", "local", "subscription", "api"]),
      premium: z.boolean(),
      ceilingMicroUsd: uint.nullable(),
      dispatched: z.boolean(),
      receipt: usageSchema.nullable(),
    }),
  ),
  freeze: z
    .enum([
      "UNKNOWN_USAGE",
      "COST_OVERRUN",
      "RECEIPT_CONFLICT",
      "ACCOUNTING_OVERFLOW",
    ])
    .nullable(),
});
