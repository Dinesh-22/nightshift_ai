# ADR-0005: Admit routes and reserve spend before dispatch

## Status

Accepted

## Context

Different billing modes and incomplete usage make a single token estimate unsafe.

## Considered alternatives

Cheapest model by name, optimistic post-paid accounting, automatic premium fallback.

## Decision

Select deterministic then eligible local or approved cloud capability. Freeze policy per run. Count invocations and reserve conservative integer micro-USD atomically. Separate strict API, best-effort subscription, local and simulation.

## Rationale

Supports bounded repairs without confusing reported tokens with invoices.

## Trade-offs

Strict jobs can block despite remaining funds. No account-wide guarantee.

## Security implications

Reject unapproved destinations, uncertain prices, hidden loops and unknown strict usage. No live tests by default.

## Performance implications

Bound context and retries. Record cost per verified task only with complete attribution.

## Validation

M4 arithmetic, escalation and denial vectors, M5 usage decoding and M6 race tests.

## Revisit conditions

A new rate dimension, billing mode or verifiable provider ceiling.
