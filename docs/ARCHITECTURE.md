# NightShift AI architecture v1

Accepted design for implementation. No runtime exists at M0. Start with the [decision index](ENGINEERING_DECISIONS.md), [technology baseline](TECH_STACK.md) and [execution policy](MODEL_ROUTING.md). [Security policy](security/SECURITY_POLICY.md) takes precedence over capability requests.

## Operating model

One Linux user, one local state directory, one execution slot across CLI and server. One task describes one immutable change or check. One run owns its attempts, elapsed time, policy snapshot and budget. A dependency orders work only. Changes stay in separate worktrees until the operator reviews and integrates them. A dependent run pins its own approved base and never silently incorporates another patch.

```text
Browser ── authenticated REST / SSE ── Fastify ┐
Commander ─────────────────────────────────────┴─ runtime use cases
                                                    │
                                  pure decisions ← core → ports
                                                    │
                       SQLite store   providers   supervisor   artifact store
                                          │           │
                                scoped model I/O   owned workspace + verifier
```

Both hosts construct the same use cases. CLI run is foreground. The server starts its worker only for explicitly submitted work. On startup reconcile stale ownership before scheduling. Status, stop and report can run from another process. No detached CLI daemon or automatic execution of drafts on registration. The scheduler services queued submissions in order. CLI waits for its own submission, competing for the slot only while needed. Terminating the waiting client must never signal another run.

| Workspace | Owns | Permitted internal imports |
| --- | --- | --- |
| packages/core | value types, reducers, policy, port interfaces | none |
| packages/contracts | versioned strict Zod wire schemas, errors and public DTOs | none |
| packages/runtime | use cases, explicit DTO mapping, worker loop, supervisor, Git, verifier, report projections | core, contracts |
| packages/storage | migrations, SQLite unit of work and typed row decoding | core, contracts |
| packages/providers | capability checks and provider codecs via injected transports | core, contracts |
| apps/cli, apps/server | dependency wiring, argument or HTTP translation, shutdown | runtime, storage, providers, core, contracts |
| apps/web | queries, views, event client | contracts |

Enforce exports and import graph in lint and CI, including relative cross-package imports. No vendor types in core. Round-trip domain values through contracts in tests. Runtime injects Clock (UTC and monotonic), IdSource, Store, ProviderRegistry, Workspace, Supervisor, ArtifactStore and redacting Logger. Adapters never authorize themselves. Store offers synchronous read snapshots and short write transactions with expected version and fence. External operations accept request ID, deadline and AbortSignal. Return typed results, never vendor exceptions.

## Persistence contract

Private local XDG state under nightshift, separate from any checkout. SQLite via better-sqlite3, WAL, synchronous FULL, foreign keys on every connection, busy timeout 2,000 ms. Verify settings on open. Reject remote filesystems and unsupported versions. Use a dedicated SQLite connection per host with short indexed queries. Bound contention and surface STORE_BUSY. Keep blocking migrations outside service startup requests.

| Table | Keys and minimum fields |
| --- | --- |
| schema_migrations | version PK, checksum, appliedAt. Refuse newer schemas and drift |
| projects, policies | projectId PK, unique canonical root, device/inode, activeRevision, enabled. Policies PK (projectId, revision), immutable normalized limits, allowed operations/check IDs, provider grants and digest |
| tasks, dependencies | taskId PK, projectId, specJson, digest, priority, createdAt. Edge PK (taskId, requiresId), both task FKs, no self edge |
| runs | runId PK, taskId UNIQUE, revision, baseOid, state, version, submittedAt, firstStartedAt, deadline, stopIntent, pauseRequested, reason, lastSeq, finishedAt |
| worker | singleton slot PK, runId nullable, ownerId, generation, heartbeatAt, expiresAt, containmentId. Never reset generation |
| attempts | attemptId PK, runId, ordinal UNIQUE within run, fence, phase, workspaceId, start/end, result code, failure fingerprint |
| requests | requestId PK, attemptId UNIQUE, route, requested/resolved model, effort, auth class, policy/rate versions, decision reason, dispatch state and timestamps |
| budgets, reservations, usage | runId PK with limit snapshot and counters. Reservation PK requestId, ceiling and status. Usage PK requestId, source, counts, estimate, actual, uncertainty and settlement digest |
| checks, artifacts | PK (attemptId, checkId), outcome, exit/signal, durationMs, candidate digest, diagnostic code. artifactId PK, attemptId, kind, owned relative key, hash, size, expiry |
| events, commands | PK (runId, seq), kind, schemaVersion, at, sanitized payload. Command PK (scope, key), canonical input digest, resourceId, outcome |

Use foreign keys for all references and composite keys for policy ownership. CHECK enums, positive ordinals and safe nonnegative counters. UTC ISO timestamps with milliseconds, durations in integer ms, integer micro-USD, null for missing values. Index state/submittedAt, project/priority, reverse edges, attempt history and pending reservations. Sequence per run increments in the same write as state. No cascade of evidence. Use online backup before numbered transactional migrations, check integrity and foreign keys before reopening. Restore to a fresh private directory and reconcile outstanding work against external evidence before enabling dispatch.

## Transition contract

Tasks start as drafts with no run. Submission with the same task and digest returns the existing run forever. Different input under the same key conflicts. A new intentional job needs a new task ID. Project policy may tighten immediately, never widen a running snapshot. Reject stale policy at dispatch and require fresh submission for broader grants.

| From | Trigger and guard | To |
| --- | --- | --- |
| draft | validated submit, authorized repository and policy | queued |
| queued | eligible and claimed, attempt admitted | running |
| queued | pause, stop, failed prerequisite or denied policy | paused, canceled or blocked |
| running | provider completed, candidate captured and process tree quiescent | verifying |
| verifying | every required check passed on same digest, acceptance met, usage resolved as required, no pending stop | succeeded |
| running or verifying | confirmed stop, deadline or definitive failure | canceled, timed_out or failed |
| running or verifying | safe repair authorized, settled, cleanup confirmed and time remains | queued or paused |
| running or verifying | ownership, policy, containment or strict settlement uncertain | blocked |
| paused | explicit resume after revalidation, stop or expired deadline | queued, canceled or timed_out |
| blocked | confirmed safe reconciliation and explicit resume with retry allowance, or confirmed stop | queued or canceled |

Succeeded, failed, canceled and timed_out are terminal. UI “Completed” means succeeded. Blocked preserves its reason and may be permanently non-resumable. Expired queued retries time out. Pause during active work drains the current attempt and prevents a further claim. Successful completion still wins over a pause request. A queued run stopped before its first claim never launches. Stop persists intent first. In a race serialize by run version, reject success after committed cancellation or expiry, prefer uncertainty over a final result, then earliest stop/deadline (deadline wins ties). Late results cannot overwrite terminal evidence.

## Scheduling, dispatch and failure recovery

1. Parse and authorize before writes. Require existing same-project dependencies, reject cycles and duplicate edges. Wait for all prerequisites to succeed, propagate permanent failure as DEPENDENCY_FAILED and surface pending IDs. Eligible order is priority descending, submission time then ID ascending. No preemption.
2. Preflight outside transaction. In BEGIN IMMEDIATE recheck policy revision, eligibility, version, deadline, budget and free slot. Advance generation, set lease (15 s, heartbeat every 5 s), insert attempt, request, counters, reservation and event together. Denial records a reason without a launch. Heartbeat and mutations require owner, generation and unexpired lease. Losing the fence stops new side effects and triggers supervised cleanup.
3. Persist preparing workspace identity before creation. Recheck ownership and commit dispatch intent before the single external call. Never hold a DB transaction during I/O. Count admitted invocations even if launch fails. Set deadline at first claim, carry through pauses and restarts. Use the earlier of remaining run and attempt deadlines with a monotonic timer. Block on inconsistent clock after restart.
4. Validate events, reconcile usage once, freeze candidate and run all required independent checks in approved order. Fail fast and list remaining checks as unrun. Persist sanitized evidence and terminal transition or retry decision, release slot only after containment is confirmed empty. Append artifact metadata after atomic file publication. Missing evidence prevents success.
5. On stale lease, fence the old owner in a write transaction and enter recovery holding the slot. Mark unfinished attempt interrupted. Inspect supervisor identity and dispatch marker. Pre-dispatch, confirmed clean work can retry within limits. Post-intent requires proof of termination, billing resolution and idempotence before explicit resume. Unknown local process or remote activity quarantines the slot across all hosts. An operator may acknowledge only typed, locally recorded reconciliation evidence. Missing or conflicting evidence leaves the quarantine in place. Unknown spend freezes further paid dispatch. Never replay on elapsed lease alone. Missing PID proves nothing.
6. Compare normalized failure code, check ID and diagnostic digest. Stop on repetition, policy denial, missing prerequisite or uncertainty. At most three total attempts and one justified tier escalation per run, each with a new request and isolated candidate. Use previous diff only as reviewed bounded context. Keep original base fixed. See [routing](MODEL_ROUTING.md).

## Provider and verification boundaries

Preflight returns availability, approved model/effort, auth class, data destination, tool access, cancellation, usage semantics, enforceable bounds and isolation proof. Execute emits bounded started/progress/usage/finished records and one normalized result. Cancel returns confirmed or unknown. Unverified features return CAPABILITY_BLOCKED. Deterministic operations use no model, fake fixtures simulate errors and billing. Ollama and direct API are text-only initially. An edit requires a capable supervised provider. No generated command or blind patch application.

For strict spend, compute each billable component using integer rational rates and ceiling division, sum safely, reserve before intent, settle once by request digest. For example, at synthetic rates 3/2 and 4 micro-USD per token, 3 input and 2 output reserve 13. With 7 already held and a limit of 20 admit exactly once. Conflicting receipts, absent required dimensions or actual above ceiling freeze spending and preserve raw amounts as typed counts only. A known overrun replaces its hold with actual, unknown retains the hold. No new reservation while frozen. Distinguish subscription counters, local duration, simulated usage and non-applicable deterministic cost.

Verifier uses immutable trusted check definitions for lint, types, tests, integration, E2E, build, security and benchmark. A change requires an allowed nonempty diff, a regression that fails for the expected reason on base and passes on candidate, and all required gates. Check-only tasks require unchanged content. Pin test harness and criteria outside writable scope. Record hash, paths, base and optional commit IDs. No auto-commit of user changes.

## Evidence and operability

Report v1 joins a consistent snapshot ordered by attempt, check order and event sequence. Render deterministic JSON and escaped Markdown from the same projection. Include schema, snapshot sequence, status counts, IDs, reasons, change and artifact references, checks, security findings, timing, provider attribution, reservations, measured/estimated/unknown usage, limits and next action. Use persisted times only. A missing artifact is explicitly unavailable at retrieval. Store no mutable generated report as authority.

Use Pino allowlisted events correlated by run, attempt and request. Derive success per attempted task, duration per verified result, cancellation latency, retries, budget blocks and unknown counts. Never infer savings. [API and CLI](api/API_DESIGN.md) define consumer contracts. [Threat model](security/THREAT_MODEL.md) assigns negative tests.
