import { createHash } from "node:crypto";
import type { CheckEvidence, ExecutionResult } from "@nightshift/core";

const fromFixture = "sum(a,b)=a-b";
const expectedFixture = "sum(a,b)=a+b";
function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
type FixtureVariant = "fixed" | "unmodified" | "uncertain";

export function fixtureAdapter(variant: FixtureVariant = "fixed") {
  return {
    async produce(signal: AbortSignal): Promise<ExecutionResult> {
      if (signal.aborted) return { outcome: "blocked", code: "CANCELED" };
      if (variant === "uncertain")
        return { outcome: "uncertain", code: "SIMULATED_UNKNOWN" };
      return {
        outcome: "candidate",
        candidateDigest: digest(
          variant === "fixed" ? expectedFixture : fromFixture,
        ),
      };
    },
    async verify(
      digestToCheck: string,
      checkIds: readonly string[],
      signal: AbortSignal,
    ): Promise<readonly CheckEvidence[]> {
      return checkIds.map((checkId) => ({
        checkId,
        candidateDigest: digestToCheck,
        outcome: signal.aborted
          ? "unrun"
          : checkId === "sum.regression" &&
              digestToCheck === digest(expectedFixture)
            ? "passed"
            : "failed",
      }));
    },
  };
}
