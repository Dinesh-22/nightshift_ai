# ADR-0004: Fence one worker and quarantine ambiguous launches

## Status

Accepted

## Context

CLI and server can race. Database commit and remote dispatch cannot be atomic.

## Considered alternatives

PID files, automatic retry on lease expiration, parallel work stealing.

## Decision

Share a single durable generation lease. Record dispatch intent first. Require fresh fence on writes and independent termination proof before slot reuse. Pause drains and cancellation persists intent.

## Rationale

Prevents a second launch while an old one could still run.

## Trade-offs

Availability yields to safety. A crash before sending may still require reconciliation.

## Security implications

A PID, timeout or model response cannot prove cleanup. Preserve unknown reservations.

## Performance implications

Sequential execution bounds concurrency at the cost of queue latency.

## Validation

M2 transition table, M3 deterministic ordering, M6 stale-owner and crash injection, M7 cancellation races.

## Revisit conditions

Verified provider idempotency or demand for isolated parallel workers.
