# ADR-0010: Gate changes with reproducible offline evidence

## Status

Accepted

## Context

A future implementation session needs trustworthy milestones without paid CI.

## Considered alternatives

Live model smoke on every PR, a final manual test only, automatic deployment.

## Decision

Run deterministic focused tests and root gates per milestone. Use pinned GitHub Actions, frozen installs, secret and dependency scans, static analysis and a final clean-install rehearsal. Keep release separate from delivery.

## Rationale

Failures become attributable to a bounded change. Fixtures make CI reproducible.

## Trade-offs

Provider drift requires separate opt-in testing. A green offline job cannot certify a live integration.

## Security implications

Read-only jobs, no untrusted secrets, human security review before release and no automated deployment.

## Performance implications

Measure queue, storage and process baselines before imposing regression thresholds.

## Validation

M1 CI smoke, M11 fault matrix and M12 clean checkout evidence against final acceptance.

## Revisit conditions

New distribution channel, approved live test environment or significant CI bottleneck.
