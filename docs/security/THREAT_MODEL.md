# Threat model v1

A single operator can authorize development on trusted repositories. Files inside them, dependencies, check output, providers, browser requests and replayed events remain untrusted. Protect checkout integrity, other projects, host credentials, private source, quota, audit evidence and machine availability. Malicious host administrators, a compromised kernel and same-user malware are outside the assurance boundary. Require a dedicated trusted account. No multi-user or remote deployment.

## Flows and trust boundaries

1. Operator CLI → enrollment and local policy → private store. Browser → loopback gateway → restricted subset of the same use cases.
2. Scheduler ↔ SQLite and artifact directory. An admitted request crosses the dispatch boundary once. Crash between intent and acknowledgment is ambiguous.
3. Host Git → approved snapshot → isolated worker → quarantined candidate → independent verifier → owned worktree evidence. The host never executes candidate scripts directly.
4. Redacted context → authorized provider broker → normalized untrusted events. Local execution and provider billing can end at different times.
5. Sanitized evidence → projections → terminal, Markdown, JSON and browser. Reports and error messages remain attack surfaces.

## Abuse cases and release tests

Priority reflects potential damage before mitigation. Every control below is planned and unverified. A critical gap blocks the affected route. High risks require denial or documented residual review. The [policy](SECURITY_POLICY.md) specifies enforcement.

| ID / priority | Failure and impact | Control and negative test | Owner / residual risk |
| --- | --- | --- | --- |
| T01 Critical | Root replacement or path escape writes another checkout | Recheck ownership, identity and no-follow access. Swap directory for symlink after enrollment and assert untouched sentinel | M7 runtime. Block mutable roots |
| T02 Critical | Repository prompts, hooks or arguments obtain host execution | Fixed registry, sanitized Git and argv, no tool grants. Feed shell syntax, malicious config and instruction text. Assert no extra process | M3/M7 runtime. Trusted binaries still matter |
| T03 Critical | Descendant persists, exfiltrates data or exhausts host | Restricted staging, no network or secrets, resource limits and positive cleanup. Probe forbidden sentinel, egress, output flood and orphan child | M7/M11 supervisor. Kernel vulnerabilities remain |
| T04 Critical | Provider sees unauthorized data or crosses billing mode | Explicit destination, minimal context, no redirects or fallback. Reject mismatched model, auth, scope and tool request before dispatch | M4/M5 providers. Approved recipients can retain data |
| T05 Critical | Concurrent claim, replay or crash duplicates effects | Unique keys, fence, intent, reconciliation. Race two hosts and kill at every dispatch boundary. One invocation or quarantine | M6 storage. Remote completion may remain unknown |
| T06 Critical | Hidden retries, rounding or missing usage overspend | Conservative atomic hold, exact arithmetic and freeze. Test duplicate receipts, overrun, omitted fields and ceiling plus one | M4/M6 ledger. External invoices outside control |
| T07 High | Candidate weakens verifier or fabricates success | Immutable harness, matching digests and base regression. Modify tests, substitute output or return success with failing check | M7 verifier. Incomplete criteria miss defects |
| T08 High | Malformed stream or logs disclose secrets or exhaust memory | Bounded decoding and allowlist. Split oversized lines, inject fake secret, ANSI, HTML and hostile filename. Scan every sink | M5/M10 adapters. Manual review of retained data |
| T09 Critical | Hostile website triggers runs or reads local state | Exact authority, Origin, token and JSON checks. Test rebinding Host, foreign Origin, missing token and replay on REST and SSE | M8 server. Local malware excluded |
| T10 High | Stored injection or stale timeline misleads operator | Text rendering, CSP, event sequence and resync. Verify inert markup, dropped events, duplicate delivery and disabled stale controls | M9 web. Browser extensions excluded |
| T11 High | Corruption, disk exhaustion or backup rollback loses holds | Backups, checksums, transactional writes and restore quarantine. Simulate full disk, newer schema and stale snapshot | M6/M11 storage. External reconciliation required |
| T12 Critical | Dependency or CI action gains secrets or write access | Reviewed frozen inputs, pinned actions, restricted job. Check divergent lock, forbidden lifecycle script and elevated token manifest | M1/M11/M12 delivery. Upstream compromise possible |

Reassess on new OS, exposed endpoint, writable mount, executable, authentication mode, model tool, schema ownership change or incident. Record reproduced evidence, updated ADR and release decision. Reviewers should trace each ID to a passing test or an explicit feature block.
