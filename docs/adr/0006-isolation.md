# ADR-0006: Separate host Git from contained execution

## Status

Accepted

## Context

A worktree shares repository metadata. Even a test can execute repository-controlled code.

## Considered alternatives

Host subprocess alone, writable repository mount, privileged container.

## Decision

Control Git from the trusted host. Stage only granted files into a reviewed, offline rootless container. Use an external supervisor and an independent frozen verifier. Allow only a labeled synthetic fallback if containment fails.

## Rationale

Limits both user checkout exposure and descendant lifetime.

## Trade-offs

Requires platform support, image preparation and extra copies. Live agent routes can remain blocked.

## Security implications

No socket, secrets, unrelated mounts, unrestricted network or generated commands. Fail closed on ambiguous ownership.

## Performance implications

Measure startup, copy size and termination latency. Bound volumes and output.

## Validation

M7 sentinel, symlink, child cleanup, no-egress and verification tamper tests.

## Revisit conditions

A verified alternative sandbox, another OS or required new egress.
