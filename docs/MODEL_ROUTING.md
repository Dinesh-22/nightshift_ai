# NightShift AI — model selection and resource policy

Status: accepted v1 policy, 2026-12-13. Treat catalog entries and rates as supplied examples until verified during live preflight. Applies both as guidance to repository developers and as a specification for the runtime router. Only the runtime supervisor can enforce configured execution limits. These instructions cannot change the model of a running Codex session, set a hard provider token cap or authorize billing.

## 1. Approved model catalog

Prefer the cheapest capable route that meets the task's verification and privacy requirements. Use exact model IDs only after checking the installed client/account/provider catalog. The figures below are standard uncached OpenAI API USD per million tokens checked on 2026-12-13; Codex subscription/credit usage is different. Verify rates again before enabling a spend-based policy.

| Route | Model ID / tool | Input | Output | Default purpose |
| --- | --- | ---: | ---: | --- |
| Deterministic | Git, rg, tsc, ESLint, Prettier, Vitest, SQL, report templates | 0 | 0 | Search, format, compile, validate, test, parse known events, compute budgets and reports. |
| Local text | Ollama, approved installed 4B–7B quantized model | 0 cloud | 0 cloud | Redacted log triage, categorization, extraction, draft summaries. |
| Economy | `gpt-6-luna` | $0.10 | $0.50 | Bounded edits, simple test stubs, structured summaries or classifications. |
| Efficient | `gpt-6.1-terra` | $1.00 | $5.00 | Focused bug fixes, localized UI changes and documentation needing judgment. |
| Default engineer | `gpt-6.2-sol` | $2.00 | $10.00 | Feature slices, integration tests, ordinary debugging, focused code review. |
| Principal engineer | `gpt-6.3-astra` | $8.00 | $40.00 | Architectural trade-offs, concurrency/state correctness, complex cross-module bugs, high-risk review. |

The local route is not cost-free in electricity, memory or time. For an RTX 4060 8 GB system, begin with one small quantized coding/text model, a modest context and concurrency 1. Check available VRAM and actual installed model tags. Do not auto-download models or assume local tool calling is supported.

## 2. Routing matrix

| Task | First choice | Escalation if justified | Verification |
| --- | --- | --- | --- |
| Inventory files / symbols, dependency listing | Deterministic | None | Search/tool exit status |
| Format, lint auto-fix, typecheck, test, benchmark | Deterministic | Model only for substantive fix | Exact commands and outcomes |
| Log triage / morning report | Deterministic template, optional local | Luna | Validate schema; preserve original evidence |
| Small docs or repetitive edits | Local/Luna, if allowed and capable | Terra | Diff and affected tests |
| Single-module fix or small UI refinement | Terra | Sol | Regression test / visual check |
| Feature implementation / test design | Sol | Astra for genuinely hard blockers | Unit + integration tests |
| Routine independent diff review | Sol | Astra for critical invariants | Review evidence, run tests separately |
| System design / migration strategy | Astra, only with explicit allocation | None; human review | ADR, alternatives, risks, proof of concept |
| Scheduler race, cancellation, crash recovery, budget invariants | Sol for small known fixes; Astra for complex/high-risk reasoning | Human review if unresolved | Failure injection, deterministic invariant tests |
| Security-sensitive design | Astra if approved for data | Human review mandatory before release | Threat model and negative tests |
| Provider unavailable / budget unknown / authorization denied | Block or explicit safe offline route | No automatic paid fallback | Recorded reason |

Reasoning effort: low for bounded transformations, medium for ordinary implementation and initial Astra work; high only for an approved difficult task. Never default to xhigh/max, Ultra, subagents or persistent turns. Check supported effort settings for the specific provider and model. Lower effort does not guarantee correctness or a hard spend ceiling.

## 3. Initial overnight policy (illustrative config contract)

These values describe the intended runtime, not a config file already implemented. Validate unknown keys, invalid units and impossible combinations. Defaults are offline; a user must opt in to live requests and explicitly select an authorized provider and data scope.

```yaml
profile: overnight-economy
cloudEnabled: false
provider: fake
maxRunMinutes: 360
maxAttemptMinutes: 20
maxCloudInvocations: 6
maxAstraInvocations: 0
maxAttemptsPerTask: 3      # initial attempt + at most two repairs
maxConcurrentJobs: 1
maxConcurrentCloudCalls: 1
maxRetainedLogBytesPerAttempt: 262144
maxTaskContextTokensEstimate: 12000
maxExcerptLines: 120
strictSpendLimit: true
maxEstimatedApiCostMicroUsd: 2000000  # $2.00, illustrative explicit opt-in cap
allowPersistentTurns: false
allowAutomaticPaidFallback: false
```

For an approved architecture milestone, authorize at most one Astra invocation separately and count it toward the overall invocation/time/budget limit. Do not allow a model to increase its own limits. CLI provider profiles using subscription auth must explicitly choose bounded best-effort usage mode instead of strict API spend mode; leave the spend limit unset/not applicable for that profile. Do not silently switch auth modes. The context estimate is for task packaging, not total provider input; the agent may read additional files internally.

## 4. Enforced bounds versus estimates

| Control | Behavior |
| --- | --- |
| Invocation and concurrency limits | Enforce atomically before launch; count failed, canceled and ambiguous invocations; no overlapping cloud requests in v1. |
| Wall-clock limits | Enforce through supervised local processes and provider deadlines where supported; cancellation may not instantly stop remote work or billing. |
| Task/context and output bounds | Bound input packaging and retained logs locally; use supported provider output limits for direct API calls. A CLI invocation can internally make multiple calls. |
| Strict API spend policy | Admit only adapters that can conservatively bound billable usage per request, including all known fees, tool loops and retries. Refuse unknown rates/usage dimensions or unbounded behavior. Never advertise an absolute account-wide billing cap. |
| Codex CLI subscription usage | Track documented events/counters where available and stop subsequent launches at configured thresholds. No guaranteed hard token or USD ceiling; do not equate API rates with subscription billing. |
| Missing usage | Record `unknown`, never zero. In strict mode keep reservations and block further spending pending reconciliation. |

For direct API calls, maintain a versioned rate table and record integer micro-USD amounts. Before dispatch, calculate a conservative maximum using bounded total input (including instructions/tool schemas), output including reasoning tokens where billed, and all enabled tool/service fees. Assume no cache discount unless guaranteed; round upward. Reserve atomically in the ledger and require `settled cost + active reservations + new reservation <= limit`. For API pricing, 1 USD per million tokens equals 1 micro-USD per token. Use safe integer/rational arithmetic and avoid charging reasoning tokens twice if already included in output totals.

Set the provider's supported output bound and disable unbounded tool loops and hidden retries. Reconcile using documented usage fields after completion; if usage is cumulative, do not sum snapshots. Use cached-input counts only when documented as a subset of total input; use a current verified price table. If usage is incomplete, cancellation unconfirmed or billed usage exceeds a reservation, persist the uncertainty/overrun and stop new calls. Keep unknown charges separate from known spend. This application policy cannot cover calls made outside NightShift or guarantee a provider invoice.

## 5. Decision algorithm

1. Validate task schema, trust scope, allowed data destinations, required capabilities and verification criteria.
2. If a deterministic operation can produce the required result, select it with no model call.
3. Select the cheapest eligible route from the matrix; do not send confidential material to an unauthorized provider. A local route requires an installed, allowed and capable model.
4. Check provider availability, reasoning effort support, sandbox/cancellation capabilities and remaining deadline. Check invocation quotas and reserve conservative cost when strict mode is enabled.
5. Record the decision and launch once. Capture normalized events and classify the outcome. Independently verify the result using the specified checks.
6. If verification fails, try a deterministic repair or one model repair on the same route if safe. Escalate at most one tier or to a specifically approved higher route only for a documented capability gap; share a minimal diff/error/checkpoint. Total attempts remain bounded. Do not escalate on permission, quota, network policy or unknown billing failures.
7. Stop on success, a repeated identical failure, missing prerequisites, safety block, unknown strict-mode usage or exhausted limits. Save evidence for human review.

## 6. Context discipline and telemetry

Send task goal, acceptance tests, relevant file paths, minimal diff, concise previous failure, allowed commands and remaining budget. Do not attach lockfiles, generated files, whole source trees, full chat histories or unbounded logs. Prefer `rg`, line ranges, compiler diagnostics and cached deterministic artifacts. Summarize once per milestone using templates. Keep independent task sessions short; reuse sessions only when continuity is worth the context cost.

Record run/task/attempt/request IDs, requested and resolved model, auth/billing mode (not credentials), reasoning setting, route reason, timestamps, usage source, input/cached/output counts if available, estimated or measured cost status, reservations, result and verification evidence. Report measured, estimated and unknown separately. Never claim savings without a comparable baseline.

## 7. Codex developer usage

Switch models between separate CLI invocations or using `/model` in interactive Codex. A Markdown instruction cannot switch models automatically. The model choices below are examples and require account support.

```sh
codex -m gpt-6.3-astra  # bounded architecture / difficult review
codex -m gpt-6.2-sol    # feature development
codex -m gpt-6.1-terra  # focused fixes and docs
codex -m gpt-6-luna     # narrow edits or summaries
```

GPT-6.3 Astra with ChatGPT sign-in requires Codex CLI 0.177.1 or later according to OpenAI's help documentation as of the verification date. Check `codex --version`, `codex exec --help` and `/model`. Do not install or upgrade tools unattended. If a preferred model is unavailable, report it; require explicit approval for a different paid route.

## References for implementation preflight

- Official model catalog and API pricing: https://developers.openai.com/api/docs/models
- Codex model names and selection: https://learn.chatgpt.com/docs/models
- Codex CLI flags: https://learn.chatgpt.com/docs/cli/reference
- Account/client availability: https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex
