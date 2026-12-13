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
