# Milestone roadmap

Each plan starts from the checked-out repository and names its prerequisite, contracts, steps and verification commands. Execute in order. Keep one active plan and record evidence in [PROGRESS.md](../PROGRESS.md) and [REPORT.md](../REPORT.md). Future implementation authority comes from the operator.

| Milestone | Gate |
| --- | --- |
| [M0](M0.md) | Decisions, contracts, threat model and handoff |
| [M1](M1.md) | Pinned npm workspace and validated contracts |
| [M2](M2.md) | Pure domain and state invariants |
| [M3](M3.md) | Ordered queue and foreground CLI with injected adapters |
| [M4](M4.md) | Routing and conservative budget admission |
| [M5](M5.md) | Offline provider contracts and capability gates |
| [M6](M6.md) | Durable storage, ownership and crash recovery |
| [M7](M7.md) | Containment, verification, reports and BUILD offline CLI acceptance |
| [M8](M8.md) | Authenticated local API and replayable events |
| [M9](M9.md) | Accessible dashboard on real loopback data |
| [M10](M10.md) | Repeatable reports and operator experience |
| [M11](M11.md) | Failure injection, performance and security evidence |
| [M12](M12.md) | Clean install, acceptance rehearsal and authorized delivery |

## Final acceptance map

| Master prompt criterion | Milestone owner and evidence |
| --- | --- |
| Install | M12 pinned clean npm install and CLI help |
| Register local Git repository | M7 allowlisted fixture enrollment, invalid path rejected and checkout preserved |
| Define structured task | M3 create draft, reject invalid input and dependencies |
| Configure models and budgets | M4 admission vectors, M9 effective policy view and revision conflict |
| Execute offline or supported route | M7 deterministic demo and M5 capability evidence |
| Monitor progress | M8 replay plus M9 reconnect and live check history |
| Cancel or recover | M6 crash boundary and M7 actual timeout/stop checks, where supported |
| Verify resulting changes | M7 base regression, candidate passes, no change published on failure |
| Generate report | M10 repeatable CLI JSON/Markdown and API parity |
| Dashboard history and reports | M9/M10 browser workflow with real service |
| Final checks, docs and delivery | M12 clean rehearsal, evidence and remote SHA verification |

For each execution milestone record applicable gates, fixtures, observed exit codes, security limits and missing capabilities. Milestone completion requires verified acceptance. If live use or isolation cannot be verified, record the feature block and preserve the offline scope. After verifying a milestone, review changed files and secrets, commit it and push only within authorized branch and execution scope. Never force push.
