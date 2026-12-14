import { z } from "zod";

const state = z.enum([
  "queued",
  "running",
  "verifying",
  "succeeded",
  "failed",
  "blocked",
  "canceled",
  "timed_out",
  "paused",
]);
export type RunState = z.infer<typeof state>;
export const runSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  title: z.string(),
  projectId: z.string().nullable(),
  state,
  version: z.number().int(),
  lastSeq: z.number().int(),
  reason: z.string().nullable(),
  attemptCount: z.number().int(),
  submittedAtMs: z.number(),
  finishedAtMs: z.number().nullable(),
  deadlineMs: z.number().nullable(),
  allowedActions: z.array(z.enum(["pause", "stop", "resume"])).default([]),
  stopIntentMs: z.number().nullable(),
});
export type Run = z.infer<typeof runSchema>;
export const projectSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  revision: z.number().int(),
  enabled: z.boolean(),
  policy: z.object({
    profile: z.string(),
    operations: z.array(z.string()),
    checks: z.array(z.string()),
    run: z.object({
      attemptTimeoutMs: z.number(),
      runTimeoutMs: z.number(),
      maxAttempts: z.number(),
    }),
  }),
});
export type Project = z.infer<typeof projectSchema>;
export const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  operation: z.string(),
  priority: z.number(),
  dependsOn: z.array(z.string()),
  acceptance: z.array(z.string()),
  timeoutMs: z.number(),
  policyProfile: z.string(),
});
export type Draft = z.infer<typeof taskSchema>;
export const checkSchema = z.object({
  ordinal: z.number(),
  candidate_digest: z.string(),
  check_id: z.string(),
  outcome: z.enum(["passed", "failed", "unrun"]),
});
const usageSchema = z.object({
  cloud: z.number(),
  premium: z.number(),
  held: z.number(),
  measured: z.number().nullable(),
  unknown: z.number(),
  mode: z.string().optional(),
  freeze: z.string().nullable().optional(),
  records: z
    .array(
      z.object({
        requestId: z.string(),
        route: z.string(),
        dispatched: z.boolean(),
        receipt: z
          .object({ kind: z.string(), microUsd: z.number().optional() })
          .nullable(),
      }),
    )
    .optional(),
});
export const reportSchema = z.object({
  simulation: z.boolean(),
  snapshot: z.object({ state, attemptCount: z.number() }),
  changes: z.array(
    z.object({ path: z.string(), digest: z.string(), attempt: z.number() }),
  ),
  checks: z.array(checkSchema),
  commits: z.array(z.string()),
  usage: usageSchema,
  limitations: z.array(z.string()),
  nextActions: z.array(z.string()),
});
export const healthSchema = z.object({
  readiness: z.boolean(),
  simulation: z.boolean(),
  worker: z.string(),
  blockedCapabilities: z.array(z.string()),
});
export const eventSchema = z.object({
  schemaVersion: z.literal(1),
  seq: z.number().int().positive(),
  kind: z.string(),
  at: z.number(),
  state,
});
export type TimelineEvent = z.infer<typeof eventSchema>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function readApi<T>(
  token: string,
  path: string,
  schema: z.ZodType<T>,
  options: RequestInit = {},
) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const reply = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (!reply.ok) {
    const raw: unknown = await reply.json().catch(() => null);
    const parsed = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(raw);
    throw new ApiError(
      reply.status,
      parsed.data?.error.message ??
        "The local service could not complete the request.",
    );
  }
  const raw: unknown = await reply.json();
  const parsed = z
    .object({ schemaVersion: z.literal(1), data: schema })
    .safeParse(raw);
  if (!parsed.success)
    throw new ApiError(
      502,
      "The local response does not match the expected format.",
    );
  return parsed.data.data;
}

export function writeOptions(
  method: "POST" | "PATCH" | "PUT",
  body: object,
  version?: number,
  key = crypto.randomUUID(),
): RequestInit {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      ...(version === undefined ? {} : { "If-Match": `"${version}"` }),
    },
    body: JSON.stringify(body),
  };
}

export function errorMessage(cause: unknown): string {
  return cause instanceof ApiError
    ? cause.message
    : "The local service is unavailable.";
}
export const displayTime = (time: number) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(time);
