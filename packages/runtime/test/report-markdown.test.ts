import { expect, it } from "vitest";
import { renderReportMarkdown } from "../src/index.js";

it("renders evidence as text and keeps an unresolved receipt distinct from measured spend", () => {
  const evidence = {
    snapshot: { id: "fixture", state: "failed", attemptCount: 1 },
    checks: [{ check_id: "sum.regression", outcome: "failed" }],
    changes: [
      {
        path: "<img src=invalid>\n[link](javascript:example)",
        digest: "candidate",
      },
    ],
    commits: [],
    artifacts: [],
    attempts: [{ ordinal: 1, phase: "failed" }],
    usage: {
      cloud: 1,
      held: 100,
      measured: null,
      unknown: 1,
      mode: "api_strict",
      freeze: "UNKNOWN_USAGE",
      records: [
        {
          requestId: "request-1",
          route: "api",
          dispatched: true,
          ceilingMicroUsd: 100,
          receipt: { kind: "unknown" },
        },
      ],
    },
    limitations: [],
    nextActions: [],
  };
  const markdown = renderReportMarkdown(evidence);
  expect(markdown).toBe(renderReportMarkdown(evidence));
  expect(markdown).toContain(
    "\\<img src=invalid\\> \\[link\\]\\(javascript:example\\)",
  );
  expect(markdown).toContain("Measured micro-USD: Unavailable");
  expect(markdown).toContain("api · unknown · reserved ceiling 100 micro-USD");
});
