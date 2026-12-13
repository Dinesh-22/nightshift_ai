# ADR-0009: Design around operator decisions and evidence

## Status

Accepted

## Context

Operators must understand risk before submission and recover failures afterward.

## Considered alternatives

Chat-first navigation, optimistic execution state and synthetic utilization charts.

## Decision

Use React, Vite, Tailwind, shadcn/ui and TanStack Query. Organize around projects, queue, live run, policies and reports. Derive allowed actions from the server and label simulation.

## Rationale

A consistent state vocabulary keeps review and recovery close to evidence.

## Trade-offs

Extra attention to offline, uncertain and unavailable states. No offline write queue.

## Security implications

Text-only rendering and cache clearing on lock. Never show editable secrets or inferred spend.

## Performance implications

Subscribe only to the active run and paginate history.

## Validation

M9 keyboard, responsive, contrast, conflict, reconnect and real backend workflows.

## Revisit conditions

Accessibility evidence, usability failures or a different deployment model.
