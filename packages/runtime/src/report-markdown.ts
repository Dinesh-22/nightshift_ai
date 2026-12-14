interface ReportEvidence {
  snapshot: { id: string; state: string; attemptCount: number };
  checks: readonly { check_id: string; outcome: string }[];
  changes: readonly { path: string; digest: string }[];
  commits: readonly string[];
  artifacts: readonly {
    ordinal: number;
    digest: string;
    expires_at: number | null;
  }[];
  attempts: readonly { ordinal: number; phase: string }[];
  usage: {
    cloud: number;
    held: number;
    measured: number | null;
    unknown: number;
    mode: string;
    freeze: string | null;
    records: readonly {
      requestId: string;
      route: string;
      dispatched: boolean;
      ceilingMicroUsd: number | null;
      receipt: { kind: string; microUsd?: number } | null;
    }[];
  };
  limitations: readonly string[];
  nextActions: readonly string[];
}

function escapeMarkdown(value: string): string {
  return value
    .replace(/[\r\n\t]/g, " ")
    .replace(/[&<>"'![\]()`*_~\\]/g, "\\$&");
}

export function renderReportMarkdown(report: ReportEvidence): string {
  const { snapshot, usage } = report;
  return (
    [
      "# NightShift synthetic run",
      "",
      `- State: ${escapeMarkdown(snapshot.state)}`,
      `- Run: ${escapeMarkdown(snapshot.id)}`,
      `- Attempts: ${snapshot.attemptCount}`,
      `- Billing mode: ${escapeMarkdown(usage.mode)}`,
      `- Cloud invocations: ${usage.cloud}`,
      `- Held micro-USD: ${usage.held}`,
      `- Measured micro-USD: ${usage.measured ?? "Unavailable"}`,
      `- Unknown usage: ${usage.unknown}`,
      "",
      "## Attempts",
      "",
      ...report.attempts.map(
        (attempt) =>
          `- Attempt ${attempt.ordinal} · ${escapeMarkdown(attempt.phase)}`,
      ),
      "",
      "## Usage records",
      "",
      ...usage.records.map((record) => {
        const status =
          record.receipt?.kind ??
          (record.dispatched ? "pending" : "not dispatched");
        const cost = record.receipt?.microUsd;
        return (
          `- ${escapeMarkdown(record.requestId)} · ${escapeMarkdown(record.route)} · ${escapeMarkdown(status)}` +
          (cost === undefined ? "" : ` · ${cost} micro-USD`) +
          (record.ceilingMicroUsd === null
            ? ""
            : ` · reserved ceiling ${record.ceilingMicroUsd} micro-USD`)
        );
      }),
      ...(usage.freeze === null
        ? []
        : [`- Spending paused · ${escapeMarkdown(usage.freeze)}`]),
      "",
      "## Verification",
      "",
      ...report.checks.map(
        (check) =>
          `- ${escapeMarkdown(check.check_id)} · ${escapeMarkdown(check.outcome)}`,
      ),
      "",
      "## Changed files",
      "",
      ...report.changes.map(
        (change) =>
          `- ${escapeMarkdown(change.path)} · ${escapeMarkdown(change.digest)}`,
      ),
      "",
      "## Commits",
      "",
      ...report.commits.map((commit) => `- ${escapeMarkdown(commit)}`),
      "",
      "## Artifacts",
      "",
      ...report.artifacts.map(
        (artifact) =>
          `- Attempt ${artifact.ordinal} · recorded digest ${escapeMarkdown(artifact.digest)} · ${artifact.expires_at === null ? "No expiry recorded" : new Date(artifact.expires_at).toISOString()}`,
      ),
      "",
      "## Limitations",
      "",
      ...report.limitations.map((limit) => `- ${escapeMarkdown(limit)}`),
      "",
      "## Next actions",
      "",
      ...report.nextActions.map((action) => `- ${escapeMarkdown(action)}`),
    ].join("\n") + "\n"
  );
}
