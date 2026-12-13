# ADR-0007: Require independent evidence and deterministic reports

## Status

Accepted

## Context

Provider assertions cannot establish a successful edit or accurate usage.

## Considered alternatives

Trust exit text, generate narrative with a model, store raw transcripts.

## Decision

Bind required check results to an immutable candidate digest. Project JSON and Markdown from one persisted snapshot. Preserve unknown values, artifact hashes and redacted reason codes.

## Rationale

An operator can audit failures and reproduce the report offline.

## Trade-offs

Constrained diagnostics may require local investigation. A passing suite only covers declared criteria.

## Security implications

Protect the harness and sanitize every sink. Never render active provider markup.

## Performance implications

Bound evidence and paginate history. Report generation requires no cloud calls.

## Validation

M7 base fails and candidate passes, M10 byte-stable exports, malicious text and uncertain usage tests.

## Revisit conditions

New report consumers, retention obligations or evidence beyond a single run.
