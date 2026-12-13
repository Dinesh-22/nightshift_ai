# ADR-0008: Use an authenticated same-origin REST and SSE service

## Status

Accepted

## Context

A local browser can reach a loopback service and reconnect mid-run.

## Considered alternatives

Unauthenticated localhost, cookie sessions, token in URL, WebSockets.

## Decision

Serve one origin with Fastify. Require exact authority, same-origin writes and a short-lived memory-held bearer. Use fetch SSE replay from committed sequence and idempotent REST mutations.

## Rationale

One-way updates and explicit commands fit the existing journal. Fetch supports authenticated reads without URL secrets.

## Trade-offs

Manual unlock on reload. Custom stream parsing and reconnection require tests.

## Security implications

No remote access, wildcard CORS, persistent client secrets or web trust expansion.

## Performance implications

Bound streams and batches. Refetch snapshots on gaps.

## Validation

M8 origin, auth, replay and expiry tests. M9 stale-view and reconnect tests.

## Revisit conditions

Remote clients, persistent sessions or bidirectional high-volume data.
