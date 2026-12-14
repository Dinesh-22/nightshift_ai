# M0 report

## Outcome

Prepared the implementation handoff with product requirements, operator workflows, an accessible design system, architecture, ten ADRs, versioned interface examples, a twelve-case threat model and the execution roadmap. The accepted design uses one npm workspace, a pure domain with local CLI and web hosts, one transactional SQLite worker slot, fail-closed execution and budget admission, and reproducible reports. The BUILD offline CLI gate spans M1–M7. The API and dashboard follow.

The design, policies and plans are delivered in `docs/` and `plans/`. Repository guides are linked from README and START_HERE. Application implementation, reports from real runs and live provider behavior are future milestones. No application run command is currently available.

## Verification

| Check | Result |
| --- | --- |
| Staged Markdown validation | Passed. 47 files, 118 local links, M0–M12, ten ADR section sets, twelve threat IDs and task JSON example |
| Credential-pattern scan | Passed. No matches for common private key, API token and credential URL forms. Dedicated Gitleaks unavailable |
| Palette contrast | Passed for specified foreground/surface and action pairs. UI behavior remains untested |
| `git diff --check` and `git diff --cached --check` | Both exited 0 |
| `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:integration`, `npm run test:e2e` | Skipped. No package manifest or application exists |
| Live provider tests, containment probes and benchmark | Skipped. Runtime design only |

## Environment, limits and delivery

Node 22.17.1, npm 10.9.2, Git 2.34.1 and Codex CLI 0.177.4 were observed. No dependency install, live product provider call or performance measurement occurred. Development-session usage is unknown. Exact dependency versions, model availability, host containment and enforceable live provider bounds remain preflight work.

Branch `codex/nightshift-mvp` uses the verified GitHub origin and base `5a33ae9`. The milestone's commit ID is available from `git log -1 --format=%H -- REPORT.md`. Unrelated pre-existing third-party skills and their lockfile remain local.

Resume with [M1](plans/M1.md) after implementation authorization and setup preflight.

## M1 workspace and contracts

Pinned npm workspaces, strict ESM TypeScript, Zod task/error contracts, bounded UTF-8 JSON with duplicate-key detection, tests and read-only CI. Kept the installed runtime as authorized. The package lock has registry integrity for 157 external entries. Registry metadata confirmed direct-package Node and peer compatibility. Lifecycle scripts stayed disabled. No live provider calls. Developer-session usage remains unknown.

| Gate | Outcome |
| --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | Passed on Node 22.17.1 and npm 10.9.2 |
| `npm run lint` | Passed after removing an unnecessary regular-expression escape |
| `npm run format:check` and `npm run typecheck` | Passed |
| `npm test` and `npm test -- --run packages/contracts` | 24 passed |
| `npm run build` | Passed. Node ESM import of the compiled exports passed |
| `npm audit --package-lock-only --audit-level=high` | Passed, zero reported vulnerabilities |
| `git diff --check` and staged whitespace check | Passed |

GitHub Actions workflow is configured. Integration and browser E2E scripts start with their corresponding milestones. Next is [M2](plans/M2.md).

## M2 domain and transitions

Implemented immutable run and attempt snapshots, a versioned reducer, checked UTC and integer arithmetic, injected ports and mapping from the validated task contract to scheduling inputs. Tested stale writes, cancellation/deadline ordering, matching candidate evidence, pause and retry limits, dependency failure, and quarantine. Adapters and persistence remain later milestones.

Local lint, format, typecheck, tests and build passed with 42 tests. `npm run test:coverage -- --coverage.include='packages/core/src/{run,values}.ts'` reported 91.32% branch coverage for the two core modules. M1 GitHub Actions run 49144467870 passed. No project test required cloud credentials. Next is [M3](plans/M3.md).

## M3 foreground simulation and queue

Added reviewed project enrollment and task/draft use cases to an in-memory queue. A single slot processes stable priority with dependency ordering and replay-safe submission within one process. Added CLI help, validated task files, structured errors and a labeled fake scenario. Verification and cancellation tests use injected fixtures. No real task subprocess or user repository was run.

Lint, format, typecheck, 49 tests, seven dedicated integration cases, build and Git whitespace checks passed. The compiled `node apps/cli/dist/index.js --json run --simulate` returned state succeeded and persisted false. Durable commands remain blocked until storage is wired. Next is [M4](plans/M4.md).

## M4 routing and budget admission

Added a deterministic-first selector that checks revision, data scope, verified capabilities, mode and deadline. It keeps paid fallback explicit and permits one justified tier increase. The budget ledger conservatively rounds each price dimension, reserves before dispatch, serializes cloud calls, settles once and freezes on unknown strict usage, conflicts or overrun. The process-local worker records offline admission, dispatch and settlement. M6 will verify SQLite atomicity and crash recovery.

Lint, format, typecheck, build, whitespace checks, 58 tests and seven integration cases passed. Core state, value, budget and routing branch coverage was 91.83%. M2 and M3 remote CI also passed. No live provider calls or spending occurred. Next is [M5](plans/M5.md).

## M5 provider boundaries

Implemented the synthetic fixture adapter, independent fixture verifier, streaming Codex JSONL decoder and injectable bounded text mappings for Ollama and OpenAI Responses. Verified formats against [Codex](https://learn.chatgpt.com/docs/non-interactive-mode), [Ollama](https://docs.ollama.com/api/generate) and [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create). Tokens retain their actual dimensions and absent usage stays unknown. Live execution is blocked until an approved broker, auth, provider capability and cancellation evidence exist. No live requests were made.

Passed lint, format, typecheck, 65 tests, 14 integration cases, build and whitespace checks. M4 remote CI passed. Next is [M6](plans/M6.md).

## M6 durable SQLite storage

Added private local state, migration/checksum validation, short immediate transactions, indexed queue and journal, transactional reservation and dispatch intent, fenced leases and backup quarantine. The CLI can enroll the synthetic demo, persist a submitted run, read its status and stop it across invocations. A restored snapshot is readable but cannot dispatch pending reconciliation. A lost post-intent worker cannot be replayed or reclaim the slot on lease expiry. The fixture route is the only CLI enrollment at this stage.

Node 22.17.1 loaded better-sqlite3 13.2.0 with SQLite 3.54.1 after the frozen install. Lint, format, typecheck, build and whitespace checks passed. There were 72 passing tests, 21 integration cases and three separate-process smoke tests covering concurrent claim and crash after dispatch intent or settlement. Failure before dispatch is covered by a paused restart case. Real containment and live calls remain unverified. Next is [M7](plans/M7.md).

## M7 verified offline fixture

Added fixed-argv host Git supervision for product-owned synthetic repositories, a dedicated worktree, independent base/candidate verification and persistent artifact/check evidence. An offline CLI rehearsal initialized a private state directory, produced the expected single-file change, verified it, and reconstructed the same report on a second read. Tests check that the source checkout stays unchanged and a linked candidate fails verification.

All root gates passed with 75 tests, 24 integration cases and three separate-process smoke cases. The fixture uses no user repository code or cloud credentials. Real repository execution, arbitrary command containment and live agents remain blocked because there is no verified rootless execution profile. The offline CLI gate passed within the synthetic scope. Next is [M8](plans/M8.md).

## M8 authenticated loopback API

Added Fastify routes and OpenAPI, memory-held bearer authorization, exact Host/Origin validation, bounded JSON/SSE and idempotent mutations backed by SQLite. Projects and route grants stay controlled by the CLI. The browser can submit already-enrolled synthetic tasks, inspect reports and narrow offline policy. The service listener is fixed to 127.0.0.1.

Passed lint, format, typecheck, 79 tests, 28 integration cases, build, Git whitespace checks and three process smoke cases. API tests exercise missing/expired auth, hostile origins, invalid Host, forwarded headers, malformed input, replay, stale revisions and event replay. Browser route enrollment of real repositories and live model grants are unavailable. Next is [M9](plans/M9.md).

## M9 dashboard checkpoint

Status: partial. Preserved the existing uncommitted dashboard and fixed terminal event-stream metadata for reconnecting clients. Removed an unused dashboard import. Added server integration assertions for terminal and caught-up streams.

`npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` (79 passed), `npm run test:integration` (28 passed), `npm run build` and `git diff --check` exited 0. `npm run test:e2e` exited 1 because the script does not exist. Browser, accessibility and responsive workflows remain unverified. The initial test run failed on temporary-directory ownership under the prior sandbox, then passed in the current environment. The web build warns about a bundle over 500 kB. Developer-session usage is unknown. No live provider calls were made. Next: implement and run the M9 browser suite and review the existing uncommitted dependency changes.

## M9–M12 offline implementation and evaluation

The clean source rehearsal verified the offline CLI, dashboard and report flow. Added browser coverage and persisted failed check evidence, unified Markdown rendering, expanded persisted report details, and recorded a reproducible queue baseline. The project purpose and design rationale are in [PROJECT_RATIONALE.md](docs/PROJECT_RATIONALE.md). The pre-existing uncommitted dashboard and lockfile were included in the rehearsal.

| Gate | Outcome |
| --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | Exit 0 in an isolated source copy. Cache-only install on Node 22.17.1 and npm 10.9.2 |
| `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` | All exited 0 in the clean copy |
| `npm test`, `npm run test:integration`, `npm run test:storage-process` | Exited 0 with 81, 28 and 3 passing, respectively |
| `NIGHTSHIFT_BROWSER=/usr/bin/google-chrome npm run test:e2e` | Exit 0. Real loopback service and disposable SQLite, including CLI/browser Markdown byte equality, reconnect, failure, keyboard cancellation and focus, both themes, Settings axe and narrow reflow, policy narrowing and lock cleanup |
| `npm run test:coverage -- --coverage.include='packages/core/src/*.ts'` | Exit 0. 92.37% branch coverage |
| `npm run benchmark` | Exit 0. 1,000 synthetic runs. Submit p95 3.75 ms, queued cancel p95 3.06 ms, journal replay p95 0.22 ms, peak RSS 146,708 KiB |
| `git diff --check` | Exit 0. Registry URL and integrity inspection passed for 320 lockfile entries. Targeted credential patterns returned no matching file names in the selected source and docs |

Manual zoom and screen-reader acceptance, artifact revalidation and retention, full-disk fault injection, registry audit, dedicated history secret scan, and authorized external delivery remain open. The synthetic fault tests invoked no live model or paid provider. Development-session usage is unknown. [Handover](handover.md) · [Threat cases and residual checks](docs/security/RELEASE_EVIDENCE.md)

## Local startup

Added root `npm start` for the frontend and backend. Verified that it builds from source, prepares the offline demo in a disposable state directory, serves the dashboard with HTTP 200, and requires authentication for API health. The Chromium workflow also passed after reinitializing a demo with a narrowed policy. Lint, format, typecheck, 81 tests, 28 integration tests, and `git diff --check` passed. No live provider calls were made.

## Startup permissions diagnostic

Reproduced the post-build failure as `STATE_DIRECTORY_UNSAFE` under a group-writable XDG state parent. Added an actionable CLI diagnostic, a documented private-path override, and a regression test. Lint, format, typecheck, 82 tests, 29 integration cases and Git whitespace checks passed.

## Live development and dark palette

Restored the previous unlock layout and applied the darker neutral palette. Verified `npm run dev` in a separate offline checkout. CSS and React edits appeared in the same unlocked Chromium page. A backend source edit rebuilt and restarted the API while preserving the development token. The API still rejects mismatched Host and Origin. Lint, format, typecheck, web build, 83 tests, 30 integration tests, and whitespace checks passed.

The development origin guard now accepts matching requests from either `localhost:5173` or `127.0.0.1:5173`. Reproduced the original HTTP 403 with the localhost host header, then verified both addresses reach token authentication in the live Chromium browser. Integration tests passed for valid writes through both addresses and rejection of crossed origins.

## Development startup build reuse

The development launcher now verifies backend source and output fingerprints before running TypeScript compilation. An isolated smoke test on alternate ports passed for cold build, warm reuse, and backend-change invalidation. Lint, formatting, and Git whitespace checks passed.
