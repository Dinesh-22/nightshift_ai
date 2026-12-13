# Execution plans — NightShift AI

Use a living execution plan for multi-package work, persisted state, process isolation, provider/budget changes or tasks that cannot be completed in one small patch. A plan must let a new engineer resume from the working tree without the previous AI transcript. Keep one active plan per milestone under `plans/`; read only that plan for routine continuation.

## Plan template

```markdown
# <milestone> — execution plan
Status: proposed | in_progress | blocked | complete
Goal: <observable outcome>
Scope: <included files/packages and excluded work>
Constraints: <trust, provider, time, budget and dependencies>
Acceptance criteria:
- [ ] <observable, testable result>

## Steps
- [ ] 1. <small vertical slice, files, verification command>
- [ ] 2. <next slice>

## Progress
- <UTC timestamp> — <completed step, command and result>

## Decisions and discoveries
- <decision, reason, alternatives, risk>

## Recovery and rollback
- <how to resume safely; how to preserve existing edits and undo own changes>

## Validation and outcome
- <exact command, exit status, evidence, skipped checks, unresolved gaps>

## Next safe action
- <one action and prerequisites>
```

## Execution contract

Before work: inspect current files, record baseline tests and identify missing prerequisites. Do not ask for approval unless necessary to cross a trust, spending, dependency or product boundary. Default to an offline implementable slice if a live prerequisite is unavailable.

During work: execute one slice at a time. Keep progress and decision notes current. Record surprising failures with concise evidence. Do not substitute planned work for executed work. Avoid large speculative plans; each step should produce a useful test or working behavior.

At interruption: preserve the diff, record actual process/budget state, note what remains uncertain and provide a safe restart command. Never assume an interrupted provider request did not incur cost. No automatic rerun of ambiguous requests. Never reset another person's edits.

At completion: run applicable root checks, review the diff, update `REPORT.md`, mark only verified acceptance criteria complete and stop. A plan is not a license to continue into unrequested features.

Reference: OpenAI's execution-plan pattern, https://developers.openai.com/cookbook/articles/codex_exec_plans (adapted to NightShift's local-first bounded workflow).
