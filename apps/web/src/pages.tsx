import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  FolderGit2,
  GitBranch,
  ListChecks,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import {
  displayTime,
  errorMessage,
  projectSchema,
  readApi,
  runSchema,
  taskSchema,
  writeOptions,
  type Draft,
  type Project,
  type Run,
} from "./api";
import { useToken } from "./session";
import {
  Button,
  Callout,
  Card,
  CardHeader,
  Empty,
  Field,
  Loading,
  Modal,
  StatusBadge,
} from "./ui";

export function Heading({
  section,
  title,
  description,
  action,
}: {
  section?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {section && (
          <div className="breadcrumb">
            Workspace <ChevronRight aria-hidden="true" /> {section}
          </div>
        )}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </header>
  );
}

export function useRuns() {
  const token = useToken();
  return useQuery({
    queryKey: ["runs"],
    queryFn: ({ signal }) =>
      readApi(token, "/runs?limit=100", z.array(runSchema), { signal }),
    refetchInterval: 10_000,
  });
}
function useProjects() {
  const token = useToken();
  return useQuery({
    queryKey: ["projects"],
    queryFn: ({ signal }) =>
      readApi(token, "/projects", z.array(projectSchema), { signal }),
  });
}

export function RunsTable({
  runs,
  reportMode = false,
}: {
  runs: readonly Run[];
  reportMode?: boolean;
}) {
  return (
    <div className="run-list">
      <div className="run-list-head">
        <span>Task</span>
        <span>Status</span>
        <span>Submitted</span>
        <span />
      </div>
      {runs.map((run) => (
        <Link
          className="run-entry"
          key={run.id}
          to={`/${reportMode ? "reports" : "runs"}/${run.id}`}
        >
          <span className="run-title">
            <span className="list-icon">
              <GitBranch aria-hidden="true" />
            </span>
            <span>
              <strong>{run.title}</strong>
              <small>
                {run.projectId ?? "Local"} · {run.id.slice(0, 8)}
              </small>
            </span>
          </span>
          <span>
            <StatusBadge state={run.state} />
          </span>
          <time dateTime={new Date(run.submittedAtMs).toISOString()}>
            {displayTime(run.submittedAtMs)}
          </time>
          <ChevronRight className="row-chevron" aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}

export function Overview() {
  const query = useRuns();
  const active =
    query.data?.filter((run) => ["running", "verifying"].includes(run.state)) ??
    [];
  const queued =
    query.data?.filter((run) => run.state === "queued").length ?? 0;
  const verified =
    query.data?.filter((run) => run.state === "succeeded").length ?? 0;
  const attention =
    query.data?.filter((run) =>
      ["failed", "blocked", "timed_out"].includes(run.state),
    ).length ?? 0;
  const latest = active[0];
  const metrics = [
    {
      title: "In progress",
      value: active.length,
      icon: Activity,
      color: "blue",
    },
    { title: "Queued", value: queued, icon: Clock3, color: "neutral" },
    { title: "Verified", value: verified, icon: CheckCircle2, color: "green" },
    {
      title: "Needs attention",
      value: attention,
      icon: CircleAlert,
      color: "amber",
    },
  ];
  return (
    <>
      <Heading
        section="Overview"
        title="Overview"
        description="Local runs, verification evidence, and work that needs attention."
        action={
          <Link className="button button-primary" to="/tasks?new=1">
            <Plus aria-hidden="true" /> New task
          </Link>
        }
      />
      {query.error && (
        <Callout kind="danger">{errorMessage(query.error)}</Callout>
      )}
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <div className="hero-label">
            <span className="status-dot" /> Offline demo
          </div>
          <h2 id="hero-title">
            {latest ? "A run is in progress" : "Run a verified change offline"}
          </h2>
          <p>
            {latest
              ? latest.title
              : "Queue a synthetic task and inspect the Git worktree, checks, and evidence it produces."}
          </p>
          <Link
            className="button button-outline"
            to={latest ? `/runs/${latest.id}` : "/tasks"}
          >
            {latest ? "Monitor run" : "Open task queue"}{" "}
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-outer" />
          <div className="orbit orbit-middle" />
          <div className="orbit orbit-inner" />
          <div className="orb-center">
            <GitBranch />
          </div>
          <div className="orb-node orb-node-top">
            <ListChecks />
          </div>
          <div className="orb-node orb-node-bottom">
            <ShieldCheck />
          </div>
        </div>
      </section>
      <section className="metrics" aria-label="Recent run counts">
        {metrics.map(({ title, value, icon: Icon, color }) => (
          <div className="metric" key={title}>
            <div className="metric-line">
              <span>{title}</span>
              <span data-color={color} className="metric-icon">
                <Icon aria-hidden="true" />
              </span>
            </div>
            <strong>{query.data ? value : "—"}</strong>
          </div>
        ))}
      </section>
      <Card>
        <CardHeader
          title="Recent runs"
          description="Latest activity from the local execution journal."
          action={
            <Link className="quiet-link" to="/reports">
              View history <ArrowRight aria-hidden="true" />
            </Link>
          }
        />
        {query.isPending ? (
          <Loading />
        ) : query.data?.length ? (
          <RunsTable runs={query.data.slice(0, 6)} />
        ) : (
          <Empty
            title="No runs yet"
            description="Start with a synthetic task to see verification and report evidence here."
            action={
              <Link className="button button-outline" to="/tasks?new=1">
                Create task
              </Link>
            }
          />
        )}
      </Card>
    </>
  );
}

export function ProjectsPage() {
  const projects = useProjects();
  return (
    <>
      <Heading
        section="Projects"
        title="Projects"
        description="Repositories approved for work on this machine."
      />
      {projects.error && (
        <Callout kind="danger">{errorMessage(projects.error)}</Callout>
      )}
      {projects.isPending ? (
        <Loading />
      ) : !projects.data?.length ? (
        <Card>
          <Empty
            title="No enrolled projects"
            description="Use nightshift init --demo to enroll the offline fixture."
          />
        </Card>
      ) : (
        <div className="two-col">
          {projects.data.map((project) => (
            <Card className="project-card" key={project.id}>
              <div className="card-header">
                <span className="tile-icon">
                  <FolderGit2 aria-hidden="true" />
                </span>
                <span className="badge">
                  {project.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
              <div className="panel-body">
                <h2>{project.displayName}</h2>
                <p>Owned synthetic Git fixture</p>
                <dl className="details">
                  <div>
                    <dt>Policy revision</dt>
                    <dd>{project.revision}</dd>
                  </div>
                  <div>
                    <dt>Approved checks</dt>
                    <dd>{project.policy.checks.join(", ")}</dd>
                  </div>
                </dl>
                <Link className="quiet-link" to="/policies">
                  Review policy <ArrowRight aria-hidden="true" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function TaskForm({
  project,
  open,
  onChange,
}: {
  project: Project;
  open: boolean;
  onChange: (open: boolean) => void;
}) {
  const token = useToken();
  const query = useQueryClient();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("50");
  const [timeout, setTimeoutMs] = useState(
    String(Math.min(project.policy.run.attemptTimeoutMs, 30_000)),
  );
  const request = useMutation({
    mutationFn: (event: {
      id: string;
      title: string;
      priority: number;
      timeoutMs: number;
    }) =>
      readApi(
        token,
        "/tasks",
        taskSchema,
        writeOptions("POST", {
          schemaVersion: 1,
          ...event,
          projectId: project.id,
          operation: "fixture.fix-sum",
          acceptance: project.policy.checks,
          policyProfile: project.policy.profile,
        }),
      ),
    onSuccess: async () => {
      await query.invalidateQueries({ queryKey: ["tasks"] });
      setTitle("");
      onChange(false);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    request.mutate({
      id: crypto.randomUUID(),
      title: title.trim(),
      priority: Number(priority),
      timeoutMs: Number(timeout),
    });
  }
  return (
    <Modal
      open={open}
      onChange={onChange}
      title="New task"
      description="Define and review a bounded task for the synthetic fixture."
    >
      <form className="dialog-form" onSubmit={submit}>
        <Field label="Task title" id="task-title">
          <input
            id="task-title"
            required
            maxLength={160}
            data-initial-focus
            value={title}
            placeholder="Correct integer addition"
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <div className="form-grid">
          <Field label="Priority" id="task-priority">
            <input
              id="task-priority"
              type="number"
              min="0"
              max="100"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            />
          </Field>
          <Field label="Timeout (ms)" id="task-timeout">
            <input
              id="task-timeout"
              type="number"
              min="1000"
              max={project.policy.run.attemptTimeoutMs}
              value={timeout}
              onChange={(event) => setTimeoutMs(event.target.value)}
            />
          </Field>
        </div>
        <div className="form-summary">
          <ShieldCheck aria-hidden="true" />
          <div>
            <strong>Offline verification</strong>
            <small>
              {project.displayName} · {project.policy.checks.join(", ")}
            </small>
          </div>
        </div>
        {request.error && (
          <Callout kind="danger">{errorMessage(request.error)}</Callout>
        )}
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => onChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={request.isPending || title.trim() === ""}
          >
            {request.isPending ? "Saving…" : "Save draft"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TasksPage() {
  const token = useToken();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [review, setReview] = useState<Draft | null>(null);
  const projects = useProjects();
  const project = projects.data?.find((item) => item.enabled);
  const tasks = useQuery({
    queryKey: ["tasks"],
    queryFn: ({ signal }) =>
      readApi(token, "/tasks", z.array(taskSchema), { signal }),
  });
  const runs = useRuns();
  const submit = useMutation({
    mutationFn: (input: { task: Draft; revision: number }) =>
      readApi(
        token,
        "/runs",
        runSchema,
        writeOptions("POST", {
          taskId: input.task.id,
          projectRevision: input.revision,
        }),
      ),
    onSuccess: async (run) => {
      await queryClient.invalidateQueries({ queryKey: ["runs"] });
      setReview(null);
      navigate(`/runs/${run.id}`);
    },
  });
  return (
    <>
      <Heading
        section="Tasks"
        title="Task queue"
        description="Create drafts and review their policy before submitting."
        action={
          <Button disabled={!project} onClick={() => setParams({ new: "1" })}>
            <Plus aria-hidden="true" /> New task
          </Button>
        }
      />
      {!project && !projects.isPending && (
        <Callout>
          Enroll the synthetic fixture with <code>nightshift init --demo</code>{" "}
          before creating a task.
        </Callout>
      )}
      {tasks.error && (
        <Callout kind="danger">{errorMessage(tasks.error)}</Callout>
      )}
      <Card>
        <CardHeader
          title="Tasks"
          description="Drafts and their most recent execution states."
        />
        {tasks.isPending ? (
          <Loading />
        ) : tasks.data?.length ? (
          <div className="task-list">
            {tasks.data.map((task) => {
              const run = runs.data?.find((item) => item.taskId === task.id);
              return (
                <div className="task-row" key={task.id}>
                  <span className="list-icon">
                    <ListChecks aria-hidden="true" />
                  </span>
                  <div className="task-label">
                    <strong>{task.title}</strong>
                    <small>
                      {task.projectId} · Priority {task.priority}
                    </small>
                  </div>
                  {run ? (
                    <StatusBadge state={run.state} />
                  ) : (
                    <span className="badge">Draft</span>
                  )}
                  {run ? (
                    <Link className="quiet-link" to={`/runs/${run.id}`}>
                      View run <ArrowRight aria-hidden="true" />
                    </Link>
                  ) : (
                    <Button
                      variant="outline"
                      disabled={!project}
                      onClick={() => {
                        submit.reset();
                        setReview(task);
                      }}
                    >
                      Review
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty
            title="No tasks yet"
            description="Start by creating a task draft for the offline fixture."
            action={
              <Button
                variant="outline"
                disabled={!project}
                onClick={() => setParams({ new: "1" })}
              >
                Create first task
              </Button>
            }
          />
        )}
      </Card>
      {project && (
        <TaskForm
          project={project}
          open={params.get("new") === "1"}
          onChange={(open) => setParams(open ? { new: "1" } : {})}
        />
      )}
      {review && project && (
        <Modal
          open
          onChange={(open) => {
            if (!open) setReview(null);
          }}
          title="Review task"
          description={review.title}
        >
          <dl className="details review-details">
            <div>
              <dt>Execution</dt>
              <dd>Offline synthetic fixture</dd>
            </div>
            <div>
              <dt>External destination</dt>
              <dd>None</dd>
            </div>
            <div>
              <dt>Policy revision</dt>
              <dd>{project.revision}</dd>
            </div>
            <div>
              <dt>Required checks</dt>
              <dd>{review.acceptance.join(", ")}</dd>
            </div>
            <div>
              <dt>Attempt timeout</dt>
              <dd>{review.timeoutMs.toLocaleString()} ms</dd>
            </div>
          </dl>
          {submit.error && (
            <Callout kind="danger">{errorMessage(submit.error)}</Callout>
          )}
          <div className="dialog-actions">
            <Button variant="outline" onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              disabled={submit.isPending}
              onClick={() =>
                submit.mutate({ task: review, revision: project.revision })
              }
            >
              {submit.isPending ? "Submitting…" : "Queue task"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function PolicyCard({ project }: { project: Project }) {
  const token = useToken();
  const query = useQueryClient();
  const [timeout, setTimeoutMs] = useState(
    String(project.policy.run.attemptTimeoutMs),
  );
  const [attempts, setAttempts] = useState(
    String(project.policy.run.maxAttempts),
  );
  const change = useMutation({
    mutationFn: () =>
      readApi(
        token,
        `/projects/${project.id}/budget`,
        projectSchema,
        writeOptions(
          "PUT",
          { timeoutMs: Number(timeout), maxAttempts: Number(attempts) },
          project.revision,
        ),
      ),
    onSuccess: async () => query.invalidateQueries({ queryKey: ["projects"] }),
  });
  return (
    <Card>
      <CardHeader
        title="Execution limits"
        description={`${project.displayName} · Revision ${project.revision}`}
      />
      <form
        className="panel-body form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate();
        }}
      >
        <Field label="Attempt timeout (ms)" id="policy-timeout">
          <input
            id="policy-timeout"
            type="number"
            min="1000"
            max={project.policy.run.attemptTimeoutMs}
            value={timeout}
            onChange={(event) => setTimeoutMs(event.target.value)}
          />
        </Field>
        <Field label="Maximum attempts" id="policy-attempts">
          <input
            id="policy-attempts"
            type="number"
            min="1"
            max={project.policy.run.maxAttempts}
            value={attempts}
            onChange={(event) => setAttempts(event.target.value)}
          />
        </Field>
        {change.error && (
          <Callout kind="danger">{errorMessage(change.error)}</Callout>
        )}
        <Button variant="outline" type="submit" disabled={change.isPending}>
          Save limits <ArrowDownRight aria-hidden="true" />
        </Button>
      </form>
    </Card>
  );
}
export function PoliciesPage() {
  const projects = useProjects();
  const project = projects.data?.[0];
  return (
    <>
      <Heading
        section="Policies"
        title="Policies"
        description="Review the active route and narrow execution limits."
      />
      {projects.error && (
        <Callout kind="danger">{errorMessage(projects.error)}</Callout>
      )}
      <div className="two-col">
        <Card>
          <CardHeader
            title="Provider routing"
            description="Current capability for this workspace."
          />
          <div className="panel-body">
            <div className="inline-status">
              <span className="status-dot" /> Deterministic · Offline
            </div>
            <p className="hint">
              Cloud calls and external model destinations are disabled.
            </p>
          </div>
        </Card>
        {project && (
          <PolicyCard
            key={`${project.id}-${project.revision}`}
            project={project}
          />
        )}
      </div>
    </>
  );
}

export function ReportsPage() {
  const runs = useRuns();
  const [filter, setFilter] = useState("all");
  const items =
    runs.data?.filter(
      (entry) =>
        entry.finishedAtMs !== null &&
        (filter === "all" || entry.state === filter),
    ) ?? [];
  return (
    <>
      <Heading
        section="Reports"
        title="Reports"
        description="Inspect verification evidence and outcomes from completed local runs."
      />
      {runs.error && (
        <Callout kind="danger">{errorMessage(runs.error)}</Callout>
      )}
      <Card>
        <CardHeader
          title="Run history"
          action={
            <select
              aria-label="Filter by outcome"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All outcomes</option>
              <option value="succeeded">Verified</option>
              <option value="failed">Failed</option>
              <option value="canceled">Canceled</option>
              <option value="timed_out">Timed out</option>
            </select>
          }
        />
        {runs.isPending ? (
          <Loading />
        ) : items.length ? (
          <RunsTable runs={items} reportMode />
        ) : (
          <Empty
            title="No matching reports"
            description="Completed runs appear here after the worker records an outcome."
          />
        )}
      </Card>
    </>
  );
}
