import * as Tabs from "@radix-ui/react-tabs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowLeft,
  CheckCircle2,
  GitCommitHorizontal,
  ListChecks,
  Radio,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  displayTime,
  errorMessage,
  readApi,
  reportSchema,
  runSchema,
  writeOptions,
  type Run,
} from "./api";
import { Heading } from "./pages";
import { useToken } from "./session";
import { useTimeline } from "./timeline";
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Empty,
  Loading,
  Modal,
  StatusBadge,
} from "./ui";

const kindText: Record<string, string> = {
  submitted: "Task submitted",
  claim: "Worker claimed task",
  dispatched: "Fixture started",
  progress: "Candidate evidence saved",
  usage: "Usage recorded",
  provider_finished: "Candidate ready for verification",
  verified: "Verification recorded",
  stop: "Stop requested",
  terminated: "Worker stopped",
  interrupted: "Previous attempt interrupted",
  pause: "Pause requested",
  resume: "Task resumed",
};
const activeStates = ["queued", "running", "verifying"];

function RunContent({ run, reportMode }: { run: Run; reportMode: boolean }) {
  const token = useToken();
  const query = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [confirm, setConfirm] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const timeline = useTimeline(run.id, token);
  const report = useQuery({
    queryKey: ["report", run.id],
    queryFn: ({ signal }) =>
      readApi(token, `/runs/${run.id}/report`, reportSchema, { signal }),
  });
  const changes = useMutation({
    mutationFn: (operation: "pause" | "stop" | "resume") =>
      readApi(
        token,
        `/runs/${run.id}/${operation}`,
        runSchema,
        writeOptions("POST", {}, run.version),
      ),
    onSettled: async () =>
      query.invalidateQueries({ queryKey: ["run", run.id] }),
  });
  const stale =
    timeline.connection === "reconnecting" && activeStates.includes(run.state);
  const tab =
    params.get("view") ??
    (reportMode
      ? "report"
      : run.state === "failed"
        ? "verification"
        : "timeline");
  async function exportReport() {
    setDownloadError("");
    try {
      const response = await fetch(`/api/v1/runs/${run.id}/report`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/markdown" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Report unavailable");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `nightshift-${run.id.slice(0, 8)}.md`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(
        "The report could not be exported. Refresh the run and try again.",
      );
    }
  }
  return (
    <>
      <Link
        className="quiet-link back-link"
        to={reportMode ? "/reports" : "/tasks"}
      >
        <ArrowLeft aria-hidden="true" /> {reportMode ? "Reports" : "Task queue"}
      </Link>
      <Heading
        title={run.title}
        description={`Run ${run.id.slice(0, 8)} · Synthetic fixture`}
        action={
          <div className="action-row">
            {run.allowedActions.includes("pause") && (
              <Button
                variant="outline"
                disabled={changes.isPending || stale}
                onClick={() => changes.mutate("pause")}
              >
                Pause
              </Button>
            )}
            {run.allowedActions.includes("resume") && (
              <Button
                variant="outline"
                disabled={changes.isPending || stale}
                onClick={() => changes.mutate("resume")}
              >
                Resume
              </Button>
            )}
            {run.allowedActions.includes("stop") && (
              <Button
                variant="danger"
                disabled={
                  changes.isPending || stale || run.stopIntentMs !== null
                }
                onClick={() => setConfirm(true)}
              >
                Stop
              </Button>
            )}
            <Button variant="outline" onClick={() => void exportReport()}>
              <ArrowDownToLine aria-hidden="true" /> Export report
            </Button>
          </div>
        }
      />
      {changes.error && (
        <Callout kind="danger">{errorMessage(changes.error)}</Callout>
      )}
      {downloadError && <Callout kind="danger">{downloadError}</Callout>}
      {run.reason === "EXECUTION_UNCERTAIN" && (
        <Callout kind="danger">
          Execution is unconfirmed. Review the previous attempt locally before
          resuming.
        </Callout>
      )}
      {stale && (
        <Callout>
          Connection interrupted. Run controls are paused while the dashboard
          resynchronizes.
        </Callout>
      )}
      <Card className="run-summary">
        <div>
          <span className="hint">Outcome</span>
          <StatusBadge state={run.state} />
        </div>
        <div>
          <span className="hint">Attempt</span>
          <strong>{run.attemptCount || "Pending"}</strong>
        </div>
        <div>
          <span className="hint">Deadline</span>
          <strong>
            {run.deadlineMs ? displayTime(run.deadlineMs) : "Pending"}
          </strong>
        </div>
        <div>
          <span className="hint">Route</span>
          <strong>Deterministic</strong>
        </div>
      </Card>
      {run.stopIntentMs !== null && run.finishedAtMs === null && (
        <Callout>Stop requested. Waiting for confirmation.</Callout>
      )}
      <Tabs.Root
        value={tab}
        onValueChange={(value) => setParams({ view: value })}
      >
        <Tabs.List className="tabs" aria-label="Run evidence">
          <Tabs.Trigger value="timeline">Timeline</Tabs.Trigger>
          <Tabs.Trigger value="verification">Verification</Tabs.Trigger>
          <Tabs.Trigger value="usage">Usage</Tabs.Trigger>
          <Tabs.Trigger value="report">Report</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="timeline">
          <Card>
            <CardHeader
              title="Execution timeline"
              action={
                <span className="connection">
                  <Radio aria-hidden="true" />
                  {timeline.connection === "closed"
                    ? "Recorded"
                    : timeline.connection}
                </span>
              }
            />
            {timeline.events.length ? (
              <ol className="timeline" aria-label="Recorded run events">
                {timeline.events.map((event) => (
                  <li key={event.seq}>
                    <span className="timeline-dot" />
                    <div>
                      <strong>{kindText[event.kind] ?? event.kind}</strong>
                      <small>{displayTime(event.at)}</small>
                    </div>
                    <StatusBadge state={event.state} />
                  </li>
                ))}
              </ol>
            ) : (
              <Empty
                title="Waiting for events"
                description="Run activity appears here as soon as it is recorded."
              />
            )}
          </Card>
        </Tabs.Content>
        <Tabs.Content value="verification">
          <Card>
            <CardHeader
              title="Verification"
              description="Checks tied to the candidate recorded by the worker."
            />
            {report.isPending ? (
              <Loading />
            ) : report.data?.checks.length ? (
              <div className="task-list">
                {report.data.checks.map((check) => (
                  <div
                    className="task-row"
                    key={`${check.ordinal}-${check.check_id}`}
                  >
                    <span className="list-icon">
                      <CheckCircle2 aria-hidden="true" />
                    </span>
                    <div className="task-label">
                      <strong>{check.check_id}</strong>
                      <small>
                        Attempt {check.ordinal} ·{" "}
                        {check.candidate_digest.slice(0, 12)}
                      </small>
                    </div>
                    <span className="badge">{check.outcome}</span>
                  </div>
                ))}
              </div>
            ) : (
              <Empty
                title="No checks recorded"
                description="A verification result will be available once the worker records a check."
              />
            )}
          </Card>
        </Tabs.Content>
        <Tabs.Content value="usage">
          <Card>
            <CardHeader
              title="Usage"
              description="Provider and budget categories from this run."
            />
            {report.data ? (
              <div className="panel-body">
                <dl className="details">
                  <div>
                    <dt>Cloud invocations</dt>
                    <dd>{report.data.usage.cloud}</dd>
                  </div>
                  <div>
                    <dt>Known API spend</dt>
                    <dd>
                      {report.data.usage.cloud === 0
                        ? "Not applicable"
                        : report.data.usage.measured === null
                          ? "Unavailable"
                          : `$${(report.data.usage.measured / 1e6).toFixed(6)}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Reserved micro-USD</dt>
                    <dd>{report.data.usage.held}</dd>
                  </div>
                  <div>
                    <dt>Unresolved usage records</dt>
                    <dd>{report.data.usage.unknown}</dd>
                  </div>
                </dl>
                {report.data.usage.records?.length ? (
                  <ul>
                    {report.data.usage.records.map((record) => (
                      <li key={record.requestId}>
                        {record.route} ·{" "}
                        {record.receipt?.kind === "not_applicable"
                          ? "No billable usage"
                          : (record.receipt?.kind ??
                            (record.dispatched ? "Pending" : "Not dispatched"))}
                        {record.receipt?.microUsd === undefined
                          ? ""
                          : ` · ${record.receipt.microUsd} micro-USD`}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {report.data.usage.freeze && (
                  <Callout>
                    Spending is paused. Review the recorded usage before
                    continuing.
                  </Callout>
                )}
                {report.data.usage.unknown > 0 && (
                  <Callout>
                    Known spend excludes unresolved usage records.
                  </Callout>
                )}
              </div>
            ) : (
              <Loading />
            )}
          </Card>
        </Tabs.Content>
        <Tabs.Content value="report">
          <div className="two-col">
            <Card>
              <CardHeader title="Changed files" />
              {report.data?.changes.length ? (
                <div className="task-list">
                  {report.data.changes.map((change) => (
                    <div
                      className="task-row"
                      key={`${change.attempt}-${change.path}`}
                    >
                      <span className="list-icon">
                        <ListChecks aria-hidden="true" />
                      </span>
                      <div className="task-label">
                        <strong>{change.path}</strong>
                        <small>{change.digest.slice(0, 16)}</small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty
                  title="No candidate change"
                  description="Changes appear after the worker saves evidence."
                />
              )}
            </Card>
            <Card>
              <CardHeader title="Evidence context" />
              <div className="panel-body">
                <div className="form-summary">
                  <ShieldCheck aria-hidden="true" />
                  <div>
                    <strong>Synthetic fixture</strong>
                    <small>Local evidence only · No live model calls</small>
                  </div>
                </div>
                {report.data?.commits.map((commit) => (
                  <div className="commit" key={commit}>
                    <GitCommitHorizontal aria-hidden="true" />
                    <code>{commit.slice(0, 12)}</code>
                  </div>
                ))}
                {report.data?.nextActions.map((action) => (
                  <p className="hint" key={action}>
                    {action}
                  </p>
                ))}
              </div>
            </Card>
          </div>
        </Tabs.Content>
      </Tabs.Root>
      {report.error && (
        <Callout kind="danger">{errorMessage(report.error)}</Callout>
      )}
      <Modal
        open={confirm}
        onChange={setConfirm}
        title="Stop this run?"
        description="NightShift will record a stop request and wait for the local attempt to finish cleanup."
      >
        <div className="dialog-actions">
          <Button
            data-initial-focus
            variant="outline"
            onClick={() => setConfirm(false)}
          >
            Keep running
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirm(false);
              changes.mutate("stop");
            }}
          >
            Stop run
          </Button>
        </div>
      </Modal>
    </>
  );
}

export function RunPage({ reportMode = false }: { reportMode?: boolean }) {
  const { id } = useParams();
  const token = useToken();
  const run = useQuery({
    queryKey: ["run", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) =>
      readApi(token, `/runs/${encodeURIComponent(id ?? "")}`, runSchema, {
        signal,
      }),
    refetchInterval: (query) =>
      query.state.data?.finishedAtMs === null ? 5000 : false,
  });
  if (run.error)
    return (
      <>
        <Heading
          title="Run unavailable"
          description="The requested run could not be read."
        />
        <Callout kind="danger">{errorMessage(run.error)}</Callout>
      </>
    );
  if (!run.data) return <Loading />;
  return (
    <RunContent key={run.data.id} run={run.data} reportMode={reportMode} />
  );
}
