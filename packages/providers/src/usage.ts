import { z } from "zod";

export const tokenCount = z.number().int().safe().nonnegative();

export type TokenUsage =
  | { readonly kind: "unknown" }
  | {
      readonly kind: "reported";
      readonly input: number;
      readonly output: number;
      readonly cached: number | null;
      readonly reasoning: number | null;
    };

export const unknownUsage: TokenUsage = { kind: "unknown" };

export function usage(
  input: number,
  output: number,
  cached: number | null,
  reasoning: number | null,
): TokenUsage {
  if (
    (cached !== null && cached > input) ||
    (reasoning !== null && reasoning > output)
  )
    return unknownUsage;
  return { kind: "reported", input, output, cached, reasoning };
}
