# ADR-0002: Share use cases across two local hosts

## Status

Accepted

## Context

The CLI must operate alone and later expose equivalent browser actions.

## Considered alternatives

HTTP-first daemon, separate service per adapter, shared framework models.

## Decision

Use a strict TypeScript ESM modular monolith. Both hosts inject ports into runtime. Keep core pure and Zod contracts isolated. Generate API documentation from the validated boundary.

## Rationale

One policy implementation can be exercised offline and reused without network dependencies.

## Trade-offs

Mapping between DTO and domain requires parity tests. No independent scaling.

## Security implications

Adapters cannot authorize commands. Browser imports only public contracts.

## Performance implications

In-process dispatch avoids extra hops. Keep synchronous sections bounded.

## Validation

M1 import graph, M2 domain round trips and M8 CLI versus REST parity.

## Revisit conditions

Multi-user isolation or measured host contention.
