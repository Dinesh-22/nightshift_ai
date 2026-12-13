# NightShift AI — technical architecture and engineering stack

Status: accepted M0 baseline, 2026-12-13. Targets Ubuntu 22.04/Linux first; cross-platform support is deferred. The first release is a single-user, local-first CLI, not a hosted multi-tenant service.

## 1. Technology decisions

| Layer | Selected technology | Rationale / constraint |
| --- | --- | --- |
| Runtime | Node.js 24 LTS (latest supported 24.x patch) | Mature LTS baseline; Node 26 LTS is an upgrade candidate after compatibility tests. |
| Language | TypeScript, strict, native ESM | Shared typed contracts; compile to JavaScript for distribution. |
| Workspace | npm workspaces, pinned package manager, committed lockfile | Small monorepo; no extra build orchestrator initially. |
| CLI | Commander.js | Typed command handlers; machine-readable JSON and human-readable output. |
| Runtime validation | Zod | Validate task specs, provider events, configuration and report schemas. |
| State | SQLite + better-sqlite3, explicit SQL migrations | Durable local single-writer queue; use WAL on a local filesystem, foreign keys, bounded busy timeout. Keep DB access out of domain. |
| Logging | Pino with explicit redaction | Structured, correlated, size-bounded logs; no raw prompts or credentials by default. |
| Provider integration | Codex CLI (`codex exec --json`), process adapter | Stable non-interactive surface; pin and test compatible versions. |
| Local inference | Ollama loopback HTTP; optional, installed model selected by config | Use for constrained text classification and summarization. No agent shell tools by default. |
| API integration | Official OpenAI JS SDK, Responses API (later, opt-in) | For explicit bounded requests with provider usage and output limits; not a substitute for a coding-agent runtime. |
| Process management | Node `child_process.spawn`, `AbortSignal`, Linux process-group supervision | Argument arrays, bounded output, timeout, SIGTERM then SIGKILL, and descendant cleanup. |
| Source control | Git worktrees in owned paths, dedicated branches | Preserve the user's main worktree. Not a security boundary. |
| HTTP service (phase 2) | Fastify with Zod contracts and OpenAPI | Local API bound to loopback; explicit auth and Origin checks. |
| Live status (phase 2) | Server-Sent Events | One-way run events; reconnect/replay via event IDs; REST for commands. |
| Dashboard (phase 2) | React, Vite, Tailwind CSS, shadcn/ui, TanStack Query | Typed, accessible UI; server state via queries/events. No global state library unless justified. |
| Tests | Vitest, temporary SQLite DBs, fake providers; Playwright (phase 2) | Offline, reproducible tests; verify runtime boundaries and failure paths. |
| Code quality | ESLint flat config, typescript-eslint, Prettier, `tsc` | Separate lint, format, typecheck and build gates. |
| CI | GitHub Actions, least-privilege token, pinned action SHAs | Frozen install; lint/typecheck/tests/build, dependency audit and secret scanning. No cloud AI calls. |
| Distribution | Node CLI package, optional rootless container for isolation | No Docker socket or privileged mounts; packaging/licensing review before distribution. |

Resolve compatible versions from official package metadata during an approved setup step, then pin exact versions in manifests/toolchain and commit the lockfile. Do not use `latest` at execution time. Check SQLite native addon compatibility with Node 24 and target OS before committing; if unavailable, record an ADR and choose a tested supported driver. Avoid unnecessary dependencies.

## 2. Target repository layout

The directories are a target layout, not evidence that implementation exists. Create only packages required by the active milestone.

```text
nightshift-ai/
  AGENTS.md
  BUILD.md
  PLANS.md
  .agents/skills/nightshift-engineering/
  docs/
    TECH_STACK.md
    MODEL_ROUTING.md
    adr/
  apps/
    cli/                 # composition root and CLI commands
    server/              # phase 2: local HTTP and SSE
    web/                 # phase 2: React UI
  packages/
    contracts/           # strict public wire schemas and DTOs
    core/                # task/run types, pure policies, ports, state machine
    runtime/             # scheduler, use cases, supervision, verification
    storage/             # SQLite repository and migrations
    providers/           # fake, Codex, optional Ollama/API adapters
  fixtures/              # tiny disposable repositories and captured events
  examples/              # sample config and task spec
  plans/                 # active/completed execution plans
  .github/workflows/
```

Dependencies point toward `core`: apps compose runtime, storage and providers; runtime uses core ports; storage/providers implement core ports. The UI consumes public contracts only. See [architecture](ARCHITECTURE.md) for the full graph. Do not add a package solely for a few shared utility functions. Use a single queue worker initially and inject all I/O dependencies.

## 3. Runtime architecture

```text
Task spec -> validation -> durable queue -> scheduler + policy engine
                                  |                 |
                            SQLite ledger     deterministic/model route
                                                    |
                                            isolated execution
                                                    |
                                           independent verifier
                                                    |
                                          evidence + run report
```

Suggested core entities: `Job`, `Task`, `Attempt`, `ProviderRequest`, `UsageRecord`, `BudgetReservation`, `VerificationResult`, `RunEvent`, `ArtifactRef`. Persist status changes, attempts, reservations and event sequence numbers transactionally. Use unique request/attempt IDs, schema versions, and immutable task specs. Store only bounded artifacts with local access permissions; store relative references rather than giant logs in DB rows.

Run lifecycle:

```text
queued -> running -> verifying -> succeeded
             |           |
             +-----------+-----> failed / blocked / canceled / timed_out
```

Recover a stale running/verifying attempt as `interrupted` at attempt level; the job becomes `blocked` if process or billing state is uncertain. Requeue only if the previous process is confirmed stopped and retry is authorized/idempotent. Never infer success from a missing process. Use a durable lease/fencing token for worker ownership, transactionally claim jobs, and heartbeat while active. Do not replay an uncertain cloud call automatically. Cancellation is cooperative plus process termination; retain evidence and never claim a remote operation stopped until confirmed. Do not delete user worktrees automatically.

## 4. Provider contract

Each adapter exposes capabilities (supported model IDs and effort, cancellation, usage reporting, enforceable bounds, auth mode, isolation), a preflight check, a bounded execute operation and normalized events/results. Make capabilities explicit rather than assuming one provider implements all features. Use discriminated unions for outcome, usage and cost status. Keep actual model ID, reason for routing, policy version, request ID, latency and source of usage.

The Codex adapter must consume JSONL incrementally, handle partial/malformed/unknown event types, cap line size and retained output, collect documented final usage without double-counting cumulative fields, and treat absent fields as unknown. Pin CLI version and test captured event fixtures. Do not scrape private session databases, harvest tokens or hard-code undocumented fields.

Ollama starts as text-only, with a localhost allowlist, bounded context/output, a request deadline and structured-output validation. Apply no generated patch directly from an untrusted model. If implementing an agentic local adapter later, reuse the same isolation, supervision and verifier boundaries.

## 5. Security and reliability

- Start with trusted user-owned repos and an explicitly approved root. Validate real paths, prohibit symlink traversal and limit write scope to a dedicated worktree. Worktrees share Git metadata: do not mount sensitive repository history/config into untrusted runtimes.
- Run agent and repository commands with a dedicated restricted identity/OS sandbox or appropriately configured rootless container. No Docker socket, host secrets, broad mounts, privileged mode or arbitrary agent network. Use tested Linux cgroup/process supervision as needed; stop if containment cannot be verified. Sandbox limitations must be visible.
- Separate provider authentication from task execution. Use provider-supported authentication; do not forward auth env vars to arbitrary repository commands or store them in SQLite. Reject unapproved hooks/config/plugins/MCP.
- Default to local-only data, minimal redacted prompts, explicit per-provider data authorization, restrictive permissions and bounded retention (30 days by default for managed sanitized logs). Never remove artifacts outside owned paths.
- Bound CPU, memory, disk output, wall time, child process count and network as supported by the execution environment. Use a separate hard deadline plus cleanup grace; persist cancellation before termination. Never assume `AbortSignal` alone kills grandchildren.
- For the phase-2 API: bind `127.0.0.1`, require a locally provisioned authentication token for state-changing requests and authenticated access to run artifacts/events, validate Origin/Host, do not use wildcard CORS, limit request size and rate. No remote exposure without a new threat model.
- Use SQLite backups via a consistent backup mechanism; test migrations and restore. Use the local filesystem, not network-mounted SQLite. Keep synchronous DB transactions short and never hold one during model I/O.

## 6. Quality and observability

Root scripts: `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `build`; `test:e2e` after UI. Unit tests use fake clock/runner/provider. Integration tests cover actual temporary SQLite databases, process cancellation, disposable Git fixtures, scheduler restart and full CLI exit codes. Use sanitized captured provider fixtures, no live calls in CI. Test process cleanup under timeout and cancellation, including child processes.

Measure verified task success, time per accepted task, known token usage by model, known/estimated spend, unknown usage count, budget blocks, retries, and cancellation latency. A deterministic morning report includes evidence and failures even when no model is available. Record baseline and results before making performance claims. Never present incomplete costs as a total.

## 7. Deferred until evidence justifies them

Distributed queues, PostgreSQL, Redis, Kubernetes, remote agents, multi-tenancy, autonomous PR publishing, billing, vector search, agent swarms and full application monitoring. Revisit through a small ADR: context, alternatives, decision, trade-offs, migration and rollback.

## References checked 2026-12-13

- Node.js release policy: https://nodejs.org/en/about/previous-releases
- Codex CLI flags: https://learn.chatgpt.com/docs/cli/reference
- OpenAI models: https://developers.openai.com/api/docs/models
