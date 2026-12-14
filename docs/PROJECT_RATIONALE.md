# Why NightShift AI exists

NightShift AI lets a developer describe a bounded engineering task, hand it to a local runner, and later inspect the exact evidence behind the result. An operator should be able to answer four questions before leaving a task unattended: what can run, which data can leave the machine, how much work is authorized, and what evidence will count as success.

## The design intuition

The project brief starts from a practical observation. Much of software engineering already has reliable tools with clear exit conditions. Git can identify changes, a compiler can check types, and a test runner can prove a regression case. An AI model can help where judgment is required, such as choosing an implementation, but the same model should not decide whether its own work passed. This leads to a deterministic-first router and an independent verifier. The output worth optimizing is a verified engineering result per unit of time and cost. [Product brief](../MASTER_PROMPT.md) · [Routing policy](MODEL_ROUTING.md)

Local execution supports that approach by keeping the task definition, queue, evidence, and policy on the operator’s machine. SQLite persists the job and its audit trail, while a fenced worker owns execution. Git worktrees let the developer review changes independently of their original checkout. A worktree separates source changes, and a separate containment profile is required to run code from a real repository. [Architecture](ARCHITECTURE.md) · [Isolation decision](adr/0006-isolation.md)

## How a run works

1. The operator drafts a task with a project, operation, limits, and acceptance checks. Submission records the reviewed policy revision.
2. The scheduler admits one eligible job, reserves applicable resources, and records dispatch intent. When a deterministic route can produce the result, it uses that route. Paid routes require explicit authorization and verified capabilities.
3. The worker prepares an owned workspace. Independent checks evaluate the candidate, and the scheduler persists their results. After an uncertain interruption it holds the work for investigation.
4. The CLI and loopback dashboard read the same local evidence. Reports expose the run outcome, checks, candidate changes, and uncertainty. The operator decides whether to integrate a change.

## Phases and evaluation

| Phase | What it proves |
| --- | --- |
| M0–M3 | The task contract, run lifecycle, and queue can be exercised offline. |
| M4–M6 | Route admission and accounting respect configured limits, and SQLite preserves execution ownership across restarts. |
| M7–M8 | A synthetic Git change verifies independently, and the authenticated loopback API exposes stored evidence. |
| M9 | A browser operator can submit, monitor, and control a run, then inspect the result. |
| M10–M12 | Reports agree across interfaces, failure and performance evidence is recorded, and the supported MVP can be reproduced from the pinned toolchain. |

The first supported execution scope is the explicit synthetic offline fixture. Review the milestone record for verified behavior and open acceptance criteria. Real repository execution and live AI providers require their respective containment and capability checks. [Roadmap](../plans/README.md) · [Progress](../PROGRESS.md) · [Verification evidence](../REPORT.md)
