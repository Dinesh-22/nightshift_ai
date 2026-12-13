# ADR-0001: Use one npm workspace and a CLI delivery gate

## Status

Accepted

## Context

MASTER_PROMPT expands the roadmap and names pnpm. AGENTS, BUILD and TECH_STACK require npm. BUILD calls the full offline CLI M1.

## Considered alternatives

Switch to pnpm, maintain two lockfiles or compress all CLI work into one release.

## Decision

Keep npm workspaces, one package-lock.json and npm scripts. Use MASTER_PROMPT numbering M0–M12. Its pnpm gate names map one-for-one to npm run scripts. Deliver BUILD M1 acceptance at the end of M7. A BUILD-only session ends there. Never infer implementation authority from a plan.

## Rationale

Preserves the explicit repository toolchain and full CLI acceptance while splitting risk into small milestones.

## Trade-offs

The expanded prompt’s pnpm commands are superseded. M1 alone yields no runnable product.

## Security implications

Require approved dependency and network preflight. Pin Node 24, npm, packages and CI inputs after compatibility checks.

## Performance implications

One dependency graph and install. Measure clean CI time before adding a build orchestrator.

## Validation

M1 frozen install and root checks, M7 complete BUILD demo before server work.

## Revisit conditions

An explicit toolchain override or measured workspace limitation warrants a migration ADR.
