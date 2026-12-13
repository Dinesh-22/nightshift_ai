# ADR-0011: Use the installed Node.js 22 toolchain

## Status

Accepted

## Context

M0 selected Node.js 24 LTS. The implementation host runs Node.js 22.17.1 with npm 10.9.2. The operator directed us to keep the installed Node version and approved pinned project dependencies on it.

## Considered alternatives

Install Node 24, switch to the installed Node 26, or postpone the workspace pending a toolchain change.

## Decision

Use Node 22.17.1 and npm 10.9.2 for implementation and CI. Pin the reproduction version in .nvmrc and use compatible Node 22 packages. This supersedes the runtime-version portion of the M0 technology baseline.

## Rationale

A single existing toolchain keeps the setup reproducible and honors the operator's constraint.

## Trade-offs

The baseline lacks fixes from later Node 22 patches. Before shipping, review the patch support and advisories. Compatibility with Node 24 and 26 remains untested.

## Security implications

Require lockfile integrity and lifecycle scripts disabled by default. Any future dependency requiring an install script gets an explicit preflight and review.

## Performance implications

No comparison between Node versions has been measured. Benchmark the chosen runtime in M11.

## Validation

Run the frozen install and all M1 gates with Node 22.17.1. Verify native driver availability and behavior against that ABI at M6.

## Revisit conditions

The operator authorizes an upgrade, security review identifies an affected runtime defect, or a required dependency drops support.
