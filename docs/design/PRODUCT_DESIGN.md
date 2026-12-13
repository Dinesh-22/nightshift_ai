# Product design

**NightShift AI** · Your computer works while you sleep.

The operator is a developer delegating a bounded task on one trusted machine. Before leaving, they need to know what may run, where code can go, what can be spent and what counts as success. On return they need the result, evidence and a safe next action. No chat transcript is required.

## Primary journey

1. Run doctor and init --demo. See “Synthetic demo · offline” and explicit capability gaps. Real enrollment starts in CLI with a reviewed project root, policy and check registry. Dashboard unlock instructions point to the session file without displaying a token.
2. Add a task. Select enrolled project, operation, title, approved files and goal when applicable, required checks, dependencies, priority, timeout and profile. Inline errors preserve edits. Saving creates a draft. No model call or execution.
3. Review before submission. Show project, current revision, allowed route, data destination, retry count, deadline policy, verification list and spend mode. Flag absent checks, disabled containment and unknown billing. “Queue task” submits once. A policy change requires fresh review. Draft and queued have separate labels.
4. Follow the run. Show status, attempt number, remaining time, selected route and reason, held funds and most recent check. Pause explains that the current attempt may finish. Stop confirmation names the run and warns about possible remote billing. Show “Stop requested” until acknowledged. Reconnect without losing position.
5. Review the result. Lead with verified outcome or first blocking reason, then changed files, base and candidate evidence, failed checks, usage uncertainty and next action. Offer copyable CLI report command and Markdown download. Manual review and integration remain with the developer.

## Navigation and page contracts

| Route | Question and contents | Main action / recovery |
| --- | --- | --- |
| / | What needs attention? Active run, blocked runs, waiting dependencies and recent verified results | Open highest urgency run, otherwise create task or follow enrollment guide |
| /projects | Which repos are authorized? Alias, status, revision, allowed checks and capabilities | Activate pending enrollment, rename or disable. New trust goes through CLI |
| /tasks | What will execute? Project and state filters, priority, dependency chain and attempt count | New task, review draft, queue, inspect dependency |
| /runs/:id | What is happening? Status header, intent controls, ordered timeline, checks, usage and evidence tabs | Stop, pause or resume only where allowed. Show reason beside unavailable actions |
| /policies | Which routes and limits apply? Per-project providers, model/effort, eligibility, account mode and budget ceilings | Narrow grants with revision review. Link to CLI instructions for expansion |
| /reports and /reports/:id | What was verified? Filtered history, results, changes, check details, coverage gaps and cost categories | Open evidence or export. Keep failed runs visible |
| /settings | Is this session safe? Local service status, theme, capabilities, expiry and retention | Lock session, rerun local doctor when blocked |

Use [API contracts](../api/API_DESIGN.md). Query keys include project, resource, filters and cursor. Invalidate affected views after acknowledged writes. Poll summary lists every 10 s while visible, stream only the active run, refetch on focus. No optimistic success. On lock abort requests, close streams and clear caches. Persist theme only.

## Run detail layout

```text
Projects / selected project / run ID                      connection
Task title      status + simulation label            Pause    Stop
Attempt / deadline / route reason             held / known / unknown
Timeline       Verification       Usage       Report
Time      Event and reason                    Evidence / next action
```

Place the failure summary immediately under the title when blocked. Default to Verification after a failed check and Report after success. Preserve selected tab across refresh via URL. Live updates append without moving focus. When scrolled away show a “New events” control. Unknown elapsed time displays “Unavailable”. Never project a percentage from elapsed time.

## Required states and measures

- First use explains the CLI prerequisite. Empty queue offers task creation. Empty filtered results offer clear filters. Loading placeholders respect reduced motion. Display last refresh time with stale data and disable mutations until resynced.
- A missing grant names the required local review. A failed check links to its sanitized evidence. Uncertain execution reads “Execution unconfirmed. Review the previous attempt before resuming.” No retry control while ownership or billing remains ambiguous.
- Separate known API spend, estimates, unresolved holds, subscription counters and local duration. Example copy for incomplete data is “Known spend excludes 1 unresolved request”. Never display unknown as zero. Hide metrics without a valid denominator.
- Validate from a clean profile with no paid key. A keyboard user must be able to submit a demo, find its failing check, cancel another run, reconnect and export the same evidence as CLI. Measure completion, time per verified task, blocked reasons, cancellation latency and unknown usage locally. No tracking service.
