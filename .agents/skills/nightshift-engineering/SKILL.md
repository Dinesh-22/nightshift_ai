---
name: nightshift-engineering
description: Implement, debug, review, or execute bounded development milestones for the NightShift AI repository. Use when asked to scaffold its CLI, implement the durable scheduler, provider adapters, model routing, budget ledger, Git isolation, verification, reports, or later dashboard; also use for regression fixes, code reviews, and overnight development handoffs. Favor deterministic tools, narrow diffs, explicit resource limits, safe execution and evidence-backed completion. Do not use as permission to launch paid models or modify unrelated repositories.
---

# NightShift Engineering

## Start

1. Locate the NightShift AI repository root and read its `AGENTS.md`. Verify `git status --short` and the authorized scope. If the repository or permission is missing, report the blocker; do not assume this skill grants access.
2. Read the active task and acceptance criteria. For initial development, read root `BUILD.md`. For multi-step changes, use root `PLANS.md` and update the active plan; avoid rereading unrelated plans.
3. Read root `docs/TECH_STACK.md` only for architecture, dependencies, schema or boundary changes. Read `docs/MODEL_ROUTING.md` for provider calls, budgets, model decisions or execution policy. Use repository-relative paths; these are project documents, not bundled skill resources.
4. Identify the smallest independently verifiable slice. Prefer `rg`, targeted file reads and existing tests. No recursive agents or persistent mode by default. Do not invoke another model unless the user explicitly approves and the runtime policy permits it.

## Implement or fix

- Reproduce a bug with a focused failing test where practical. Describe the invariant before editing state, money, processes or permission checks.
- Modify only relevant files. Keep domain policy pure and I/O behind typed interfaces. Validate all external data and classify errors.
- For scheduler changes, test atomic admission, duplicate claims, leases, cancellation, timeout, restart and ambiguous remote state. For budget changes, test exact boundaries, concurrent reservations, unknown usage and provider overrun. For process changes, test descendant cleanup and path escapes.
- For adapters, use fake/captured event streams first; handle partial lines, malformed events, unsupported capabilities and absent usage. Avoid live provider tests unless separately authorized.
- Run focused tests after each change. Make at most two repair attempts after the first attempt; stop sooner when failure repeats or requires approval.

## Review or verify

- Review the diff against the acceptance criteria and safety boundaries. Report actionable findings ordered by severity with file/line, impact and a reproducer or evidence. Do not invent issues or claim an independent review by a different model unless one occurred.
- Run applicable root gates defined in `AGENTS.md`, including `git diff --check`; record exact commands and exit status. Do not weaken tests, fake passing outputs or hide skipped checks.
- Check that credentials are not included, raw logs are bounded/redacted, worktree paths are owned, sandbox protections remain active, provider calls are bounded and unknown usage is not reported as zero.
- Confirm no unauthorized external actions occurred. If a safety or cost guarantee is unsupported, label it as best-effort or blocked rather than calling it enforced.

## Checkpoint and finish

Update the active plan and root `REPORT.md`. Use this compact format:

```markdown
# Run report
- Goal / milestone:
- Status: complete | partial | blocked | failed
- Changes and evidence:
- Verification: command, exit status, result (include skipped checks)
- Usage: measured / estimated / unknown; auth mode; no secrets
- Limits or security caveats:
- Remaining tasks and next safe action:
```

Stop when the acceptance criteria are met or a defined stop condition occurs. Leave a reviewable diff in the authorized worktree. Do not push, deploy, purchase credits, change permissions, or continue generating work to consume the remaining time.
