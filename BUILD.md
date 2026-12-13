# NightShift AI — offline CLI acceptance gate

Use the repository `AGENTS.md`, `$nightshift-engineering`, `docs/TECH_STACK.md`, `docs/MODEL_ROUTING.md` and `PLANS.md`. Build the smallest complete, demonstrable CLI slice. The objective is a reliable development orchestrator, not an overnight agent that consumes tokens to fill time.

The original bootstrap milestone is the combined M1–M7 gate in the [roadmap](plans/README.md). This brief defines the CLI acceptance criteria. The milestone plans define the current implementation order.

## Preconditions

Work in the authorized dedicated Git repository, not a company repository. The operator must first approve dependencies, provide the pinned Node.js 22.17.1/npm 10.9.2 toolchain and prepare the lockfile/dependency cache. If a package is unavailable under the existing sandbox, record the blocker and implement any useful offline slice without weakening permissions. Do not install global packages or access live AI providers during this offline CLI gate. Tests must work without network or credentials.

## Deliverables

- Create an npm/TypeScript workspace with CLI, core, runtime, storage and providers only as needed. Pin compatible dependencies; add scripts and a README with actual runnable commands. Implement the root checks in `AGENTS.md`.
- Implement validated JSON task input: ID, title, authorized fixture repo, requested operation, acceptance checks, timeout and policy profile. Initially support one worker and an explicitly registered allowlisted verification command; no arbitrary shell strings.
- Implement a pure run/attempt state machine, deterministic routing, admission limits and a durable SQLite queue/ledger with migrations. Unknown costs must remain unknown. Include a fake provider with explicit fixtures and an offline route; no real model call is required for the offline CLI gate.
- Implement a supervised bounded process runner and trusted disposable Git fixture/worktree flow. Verify paths and preserve the source branch. If the isolation environment cannot be proven safe, restrict execution to the synthetic fixture and document why real repositories are blocked. Worktree isolation alone is insufficient.
- Build the initial Codex adapter contract and JSONL parser with captured/synthetic fixtures. Live execution must remain disabled unless runtime preflight, auth selection and sandbox/cancellation checks pass; otherwise report `blocked`. Stub unsupported capabilities explicitly. Ollama and direct API live integration remain out of scope for the offline CLI gate.
- Provide CLI commands equivalent to `nightshift init`, `nightshift run <task.json>`, `nightshift status <run-id>`, `nightshift report <run-id>`; implement safe cancellation/recovery paths and document exact command syntax. A report must work without AI.
- Add unit/integration tests for state transitions, malformed task/provider events, budget checks, unknown usage, timeout, cancellation, restart, path traversal, failed verification, and report accuracy. Record actual test evidence. Include a Git fixture with a small deterministic change, such as fixing a pure function with a regression test.

## Acceptance criteria

1. Given a temporary trusted fixture repository and valid task, the CLI creates a durable run, admits a bounded route and produces a verified change in an owned worktree without modifying the original branch.
2. Invalid configuration and policy violations are rejected before execution. When budgets/time limits are exceeded, subsequent launches are blocked and the reason is recorded.
3. A failed check never results in success; timeout/cancellation and restart do not silently create duplicate attempts. Unknown provider usage is not recorded as zero.
4. The report is reproducible from persisted state; contains status, diff/artifact references, test evidence and usage uncertainty; redacts sensitive values.
5. The offline demo and applicable checks pass, or partial results and exact blockers are recorded. The CLI remains reviewable and no live cloud calls or deployments occur. Development Git delivery follows explicit authorization.

## Order of work

Follow the [M1–M7 sequence](plans/README.md). Prioritize a functioning vertical slice and evidence over completing every adapter.

A BUILD-only session stops after the M7 CLI gate. M8 and M9 add the local Fastify service and React dashboard in an authorized MVP implementation session. Live adapters require a separate capability and usage preflight. No multi-tenancy, hosted infrastructure, payment system or automatic external PRs in this milestone.

## Stop rules

Stop at acceptance, a policy block, exhausted runtime/usage allowance, repeated identical failure, uncertain remote execution, or missing preflight. At most two repairs after the first attempt per task. Save `REPORT.md` and the active plan with completed checks, gaps and the next safe action. Do not change the instructions merely to make a failing milestone pass.
