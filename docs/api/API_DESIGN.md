# Interface contracts v1

Proposed wire examples describe future interfaces. Use strict Zod input and output schemas in packages/contracts, generate OpenAPI 3.1 from registered Fastify routes and check the resulting spec for drift. Parse all sources as unknown. Same runtime use cases for both hosts.

## Task and policy

Example synthetic task for the built-in demo, with an enrolled fixture ID.

```json
{
  "schemaVersion": 1,
  "id": "sum-fix",
  "title": "Correct integer addition",
  "projectId": "demo",
  "operation": "fixture.fix-sum",
  "acceptance": ["sum.regression"],
  "timeoutMs": 60000,
  "policyProfile": "offline",
  "priority": 50,
  "dependsOn": []
}
```

IDs match ^[a-z0-9][a-z0-9_-]{0,63}$. Generate lowercase UUIDs for new resources. Require single-line trimmed title of 1–160 characters, operation in project registry, 1–16 unique check IDs, safe timeout 1–1,200,000 ms within effective policy. Priority integer 0–100 defaults to 50. Dependencies default empty, max 32 distinct IDs. Reject unknown keys, unsafe numbers, duplicate JSON keys and bodies over 64 KiB. Never accept repo paths or command syntax in a task. Built-ins are fixture.fix-sum (generated demo only), verify (check-only), summarize (schema-checked text) and edit (authorized isolated agent only). For summarize and edit require an additional goal of 1–2,000 characters, kept private, plus approved relative file IDs. Treat text as data.

A project has id, displayName, enabled, revision, policyProfiles, operationIds and checkIds. CLI-only grants map root and file IDs to trusted paths. Policy v1 stores profile ID, route allowlist in approved order, data scope IDs, auth class, pricing version, timeout limits, concurrency one, invocation and premium caps, retries, context/output limits, spend mode and optional micro-USD ceiling. Normalize [policy examples](../MODEL_ROUTING.md) into ms. Offline default denies all live routes and permits three attempts, zero cloud calls and zero premium calls. Reject contradictory spend modes. Updates append revisions, never credentials.

## CLI surface

All commands support --help and --json. JSON success writes one versioned document to stdout. Diagnostics go to stderr. Redact and map errors consistently. Exit 0 success, 1 internal failure, 2 invalid input, 3 policy or capability block, 4 failed verification or execution, 5 canceled, 6 timed out, 7 conflict or uncertain recovery. Status and report return 0 for a successful read of a failed run.

| Command after nightshift | Behavior |
| --- | --- |
| init [--demo] | Idempotently prepare private state. Demo creates a disposable synthetic project and task file, prints its path |
| doctor | Report versions, ownership, containment and offline capabilities. No implicit live probes |
| project add <id> <root> --policy <file> / project list | Enroll reviewed root and policy or show sanitized list |
| project policy <id> --file <file> --revision <n> | Explicit local review and replacement of grants using expected revision |
| task add <file> / task list [--project <id>] | Save immutable draft or list status |
| run <file> / run --task <id> | Idempotent submit, print run ID to stderr, wait for result. SIGINT requests stop for this run |
| status <run-id> / pause <run-id> / stop <run-id> / resume <run-id> | Read, drain, request cancellation or revalidate and continue in foreground |
| report <run-id> [--json] | Markdown by default. Reconstruct evidence without provider access |
| serve | Start loopback server in foreground. Print locally protected session-file location only |

## Local transport

Serve built UI and /api/v1 from http://127.0.0.1:4317 only. Fail on port collision. Generate a random 256-bit opaque token per start using OS entropy, publish once in a private 0600 session file, rotate at restart or 8 h and invalidate open streams. Operator pastes into a masked unlock form. Keep in memory only, clear on lock, expiry or 401. Never embed in HTML, URL, storage or analytics. Authenticate every API request including health and streams using Authorization Bearer and constant-time comparison.

Check exact Host with port, reject proxy forwarding and foreign or null Origin. Require same Origin on writes. Allow omitted Origin only for authenticated safe reads. Reject cross-site fetch metadata, wildcard CORS and non-JSON writes. No cookies. Use no-store, nosniff, no-referrer and CSP with self scripts and connections, no objects, base changes or framing. Limit 120 reads and 30 mutations/minute per session, 5 failed unlocks/minute per listener and 4 streams/session. Bound headers to 8 KiB, request receipt to 10 s. See [OWASP browser request guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Resources under /api/v1

| Method and path | Input → response data |
| --- | --- |
| GET /health | readiness, schemaVersion, worker state, simulation and blocked capabilities |
| GET /projects, GET /projects/{id} | authorized summaries or detail with effective operations and checks |
| POST /projects | CLI-preauthorized enrollment ID and displayName → activated project. No path input |
| PATCH /projects/{id} | displayName or enabled → new revision, cannot grant trust |
| GET /projects/{id}/providers, PUT /projects/{id}/providers | capability list or ordered subset of preapproved provider/model/effort IDs → effective configuration |
| GET /projects/{id}/budget, PUT /projects/{id}/budget | profile limits or reduced ceilings → new revision. Widening requires CLI |
| GET /tasks, POST /tasks, GET /tasks/{id} | filter projectId/state, create draft from task v1 or read task summary with dependencies |
| GET /runs, POST /runs, GET /runs/{id} | filter projectId/taskId/state, submit taskId with projectRevision, or read snapshot |
| POST /runs/{id}/pause, /stop, /resume | empty JSON object → accepted intent and current snapshot |
| GET /runs/{id}/usage | limits, remaining, held, actual, estimated, unknown count, auth class, source and freeze reason |
| GET /runs/{id}/checks | per-attempt check evidence with artifact metadata |
| GET /runs/{id}/events | authenticated text/event-stream with optional Last-Event-ID |
| GET /runs/{id}/report | JSON report v1 or escaped text/markdown via Accept. No filesystem endpoint |

CLI project add enrolls enabled by default. Option --pending creates a disabled enrollment eligible for POST activation. Lists use opaque validated cursor scoped to query and stable sort (created time then ID descending, submission time for runs), default 25, max 100. JSON envelope is {schemaVersion:1, data, nextCursor?}. Snapshot fields are runId, taskId, projectId, state, version, lastSeq, attempt, submittedAt, deadline, finishedAt, stopIntent, pauseRequested, reason, allowedActions and simulation. Use null when unknown. Include ETag with quoted version or project revision for mutable resources.

All mutations require Idempotency-Key (UUID) and updates require If-Match. Scope key to method, canonical route and local operator. Store normalized body digest and original result reference atomically. Exact replay returns original status and reference with fresh authorized view, conflicting reuse returns 409. Check replay after authentication and before version comparison. Create returns 201, asynchronous action 202, reads and synchronous changes 200. Never retry ambiguous writes under a new key.

Errors carry {schemaVersion:1,error:{code,message,classification,correlationId,fields?}}. Fields contain names only. Map invalid input 400 INVALID_INPUT, missing auth 401 UNAUTHORIZED, origin or policy 403 POLICY_DENIED, unknown resource 404 NOT_FOUND, invalid transition or replay 409 CONFLICT, stale revision 412 STALE_VERSION, oversized 413 TOO_LARGE, media 415 INVALID_MEDIA, missing precondition 428 PRECONDITION_REQUIRED, throttle 429 RATE_LIMITED, busy 503 STORE_BUSY, unexpected 500 INTERNAL. Classify permanent, retryable, policy_blocked or uncertain. Re-fetch after conflict, never expose raw errors.

## Stream and evidence

Use authenticated fetch streaming with a bounded SSE parser. Emit event name run, id equal to decimal seq and JSON data {schemaVersion,runId,seq,at,kind,state,reason,attemptId}. Kinds are submitted, claimed, dispatched, progress, usage, check, intent, recovered and transitioned. No source data. Poll committed sequence pages of 100 from the ledger every 500 ms while subscribed. Heartbeat comments every 15 s. Disconnect slow readers at 256 KiB queued. Reconnect after 1/2/4/8/15 s capped with jitter, using last applied ID. Ignore duplicates. On gap, unsupported event, invalid cursor or 410 expired history, reload snapshot and resume from lastSeq. On terminal state refetch final evidence and close. See [SSE framing](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events).

Report v1 fields are schemaVersion, snapshot, totals, attempts, changes, commits, checks, artifacts, usage, securityFindings, limitations and nextActions. Totals partition one task by final state. Represent pending separately. Order and source follow [architecture](../ARCHITECTURE.md). An empty commits array means no commits recorded. Never fabricate an amount for missing usage.
