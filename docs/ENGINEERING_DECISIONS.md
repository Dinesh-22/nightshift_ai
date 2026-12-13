# Engineering decisions

Accepted M0 design. Acceptance chooses a direction, implementation evidence belongs in the milestone report. Keep the [ADR process](adr/README.md) small.

| ADR | Selected direction | Rejected approaches |
| --- | --- | --- |
| [0001](adr/0001-workspace.md) | Use one npm workspace and a CLI delivery gate | Switch to pnpm, maintain two lockfiles or compress all CLI work into one release. |
| [0002](adr/0002-boundaries.md) | Share use cases across two local hosts | HTTP-first daemon, separate service per adapter, shared framework models. |
| [0003](adr/0003-sqlite.md) | Persist operational truth in SQLite | Flat JSON files, append-only event sourcing, Redis or a hosted database. |
| [0004](adr/0004-ownership.md) | Fence one worker and quarantine ambiguous launches | PID files, automatic retry on lease expiration, parallel work stealing. |
| [0005](adr/0005-admission.md) | Admit routes and reserve spend before dispatch | Cheapest model by name, optimistic post-paid accounting, automatic premium fallback. |
| [0006](adr/0006-isolation.md) | Separate host Git from contained execution | Host subprocess alone, writable repository mount, privileged container. |
| [0007](adr/0007-evidence.md) | Require independent evidence and deterministic reports | Trust exit text, generate narrative with a model, store raw transcripts. |
| [0008](adr/0008-loopback.md) | Use an authenticated same-origin REST and SSE service | Unauthenticated localhost, cookie sessions, token in URL, WebSockets. |
| [0009](adr/0009-dashboard.md) | Design around operator decisions and evidence | Chat-first navigation, optimistic execution state and synthetic utilization charts. |
| [0010](adr/0010-delivery.md) | Gate changes with reproducible offline evidence | Live model smoke on every PR, a final manual test only, automatic deployment. |
| [0011](adr/0011-existing-node-toolchain.md) | Keep installed Node.js 22.17.1 and npm 10.9.2 | Installing or switching Node versions |

## Source precedence for this handoff

- The operator authorized M0 documentation, verification and delivery only. MASTER_PROMPT supplies the product scope and milestone numbering. Its automatic continuation and draft PR instructions do not apply to this handoff. Future execution needs its own scope and permissions.
- Retain AGENTS, BUILD and TECH_STACK npm requirements per ADR-0001. Map lint, format:check, typecheck, test, build, test:integration and test:e2e to the same npm scripts. BUILD M2 adapter scope is split across M4/M5/M7/M11, BUILD M3 becomes M8/M9. No live access follows from that mapping.
- Preserve source policy examples as supplied. Model names, availability, prices, client flags and date-sensitive claims are inputs to verify before use. No live model or dependency compatibility is certified by M0.
- Start with [Node releases](https://nodejs.org/en/about/previous-releases) and [driver support](https://github.com/WiseLibs/better-sqlite3) at approved preflight. Check dependency support for the exact runtime and ABI selected in ADR-0011. Do not select versions by copying an example or accepting an implicit upgrade.
