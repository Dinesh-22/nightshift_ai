import { z } from "zod";
import { parseStrictJson } from "./json.js";

export const schemaVersion = z.literal(1);
export const resourceId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const checkId = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,63}$/);

function distinct(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

const taskBase = z.strictObject({
  schemaVersion,
  id: resourceId,
  projectId: resourceId,
  title: z
    .string()
    .min(1)
    .max(160)
    .regex(/^[^\p{Cc}\u2028\u2029]+$/u)
    .refine((title) => title.trim() === title),
  acceptance: z.array(checkId).min(1).max(16).refine(distinct),
  timeoutMs: z.number().int().min(1).max(1_200_000),
  policyProfile: resourceId,
  priority: z.number().int().min(0).max(100).default(50),
  dependsOn: z
    .array(resourceId)
    .max(32)
    .refine(distinct)
    .default(() => []),
});

const context = {
  goal: z
    .string()
    .min(1)
    .max(2000)
    .refine((goal) => goal.trim().length > 0),
  fileIds: z.array(resourceId).min(1).max(32).refine(distinct),
};

export const taskV1 = z
  .discriminatedUnion("operation", [
    taskBase.extend({ operation: z.literal("fixture.fix-sum") }),
    taskBase.extend({ operation: z.literal("verify") }),
    taskBase.extend({ operation: z.literal("summarize"), ...context }),
    taskBase.extend({ operation: z.literal("edit"), ...context }),
  ])
  .refine(({ id, dependsOn }) => !dependsOn.includes(id), {
    path: ["dependsOn"],
    message: "A task cannot depend on itself",
  });

export type TaskV1 = z.infer<typeof taskV1>;

export function decodeTask(input: Uint8Array) {
  const parsed = parseStrictJson(input);
  if (!parsed.ok) return parsed;

  const task = taskV1.safeParse(parsed.value);
  if (!task.success) return { ok: false, code: "INVALID_INPUT" } as const;
  return { ok: true, value: task.data } as const;
}
