import { z } from "zod";
import { schemaVersion } from "./task.js";

export const errorCode = z.enum([
  "INVALID_INPUT",
  "UNAUTHORIZED",
  "POLICY_DENIED",
  "CAPABILITY_BLOCKED",
  "NOT_FOUND",
  "CONFLICT",
  "STALE_VERSION",
  "TOO_LARGE",
  "INVALID_MEDIA",
  "PRECONDITION_REQUIRED",
  "RATE_LIMITED",
  "STORE_BUSY",
  "INTERNAL",
]);

export const errorV1 = z.strictObject({
  schemaVersion,
  error: z.strictObject({
    code: errorCode,
    message: z.string().min(1).max(240),
    classification: z.enum([
      "permanent",
      "retryable",
      "policy_blocked",
      "uncertain",
    ]),
    correlationId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/),
    fields: z
      .array(
        z
          .string()
          .min(1)
          .max(64)
          .regex(/^[a-zA-Z0-9_.-]+$/),
      )
      .max(32)
      .optional(),
  }),
});

export type ErrorV1 = z.infer<typeof errorV1>;
