# Security policy for v1

Design requirements. No controls have shipped. Trust only the local operator, reviewed binaries and host isolation administrator. Every missing capability denies that operation. No prompt, task file, model event, UI selection or repository configuration grants authority.

## Enrollment and permissions

- CLI init creates private state (0700 directories, 0600 files, umask 077) outside projects. Reject wrong owners, hard-linked sensitive files, writable ancestors under untrusted control, symlinks or network storage. Never walk the home directory for discovery.
- Only the operator via local CLI can enroll canonical non-overlapping Git roots, grant provider destinations or expand policy. Require explicit path, expected owner and reviewed clean base. Reject links, traversal, special files, nested repos, submodules, alternate object stores and device changes. Recheck root identity and base before every use. If race-safe access cannot be established, block.
- Accept a signed-off local registry of absolute executable paths, fixed argv, timeouts, read/write scope and output predicates. Project policy selects IDs. Neither task nor browser may define executables, flags, URLs or mounts. No shell, inherited PATH lookup, terminal, inherited credentials, hooks, repository assistants or plugin discovery. Resolve data by ID against enrolled records.
- Host Git runs only in the trusted control plane with explicit cwd, empty global/system config, disabled hooks, file transport restrictions, disabled prompts and no external helpers. Reject unreviewed local config, filters, attributes and redirects before checkout. Pin a full commit ID. Use a unique owned worktree and branch per attempt. Preserve dirty or ambiguous work for human review.

## Execution profile

Use a reviewed Linux rootless container profile with an already provisioned digest-pinned image. A trusted supervisor outside the job owns lifecycle and records the containment identity before start. No daemon socket in the job. No host user namespace sharing, privileges, extra capabilities, device access, new privileges, network or writable root filesystem. Require enforced syscall and resource restrictions. Verify actual limits, mounts, identity, egress denial and descendant cleanup with synthetic probes on each profile change. See [rootless mode](https://docs.docker.com/engine/security/rootless/) and [shared Git metadata](https://git-scm.com/docs/git-worktree).

Materialize only approved regular files into an owned private staging volume, excluding Git metadata, secrets and unapproved content. No direct host repo mount. After all writers stop, validate a bounded manifest against allowed paths and file types. Reject links, metadata changes, binary output, untracked surprises and oversize changes. Copy validated bytes into the owned worktree with no-follow exclusive operations under a private parent. Verify a frozen snapshot in a fresh sandbox, with read-only harness and scratch writes separated. Rehash before publication. Never modify the original checkout.

Initial ceilings per attempt are 1 CPU, 1 GiB RAM, 64 PIDs, 256 MiB scratch, 1 MiB changed bytes across 100 files, 256 KiB retained sanitized output and 64 KiB per provider line. Abort on protocol overflow. Drain bounded streams with backpressure, terminate on 4 MiB total output. Default wall limits are 20 minutes per attempt and 360 minutes per run, configurable downward. Persist stop, signal supervised group, allow 5 s grace, kill the containment unit and require positive empty confirmation. Always close streams and timers. No signaling by recycled PID. Recovery follows [ownership rules](../ARCHITECTURE.md).

Without verified containment, only the product-owned synthetic demo is eligible. Use built-in deterministic edits and pure trusted checks on generated constants in a fresh disposable fixture. No user input code, repository scripts, arbitrary fixture paths, network, model calls or claims of real isolation. Mark as simulation. Block real execution and any unsafe test. A simulation cannot satisfy a real-process gate.

## Data, providers and interface

- Disable cloud, persistent turns and model downloads by default. Live access requires separate reviewed data scope, model, auth class, endpoint and budgets. Broker outbound transport outside the job, deny redirects and reject unsupported auth separation. Never copy user tokens. Reject Codex live execution if isolation or remote cancellation is unverified. No automatic network fallback.
- Use strict input schemas and size limits before parsing. No raw exceptions, stdout, prompts, environment, root paths, external identifiers containing secrets or source in telemetry. Store allowlisted diagnostics and opaque references only. Escape terminal controls and Markdown links/HTML. Treat changed paths as sensitive, publish approved relative paths only.
- Retain managed sanitized logs and temporary evidence for 30 days. Expire only manifest-owned verified files, leaving digest and expiry markers. Retain audit ledger and operator worktrees for explicit review. Never silently purge uncertain artifacts or unresolved reservations. Restrict backups as strictly as active data. No telemetry upload.
- Follow [loopback protocol](../api/API_DESIGN.md). Reject cross-origin requests, invalid Host, untrusted proxy headers and expired sessions. Never place tokens in URLs, persistent browser storage or logs. No public listener, remote access, arbitrary file serving or embedded third-party content.

## Incident handling and delivery

On containment doubt, secret exposure, contradictory receipt or ownership loss, disable affected dispatch, quarantine uncertain work, record a sanitized incident ID and preserve local evidence. Verify termination independently. Operator revokes exposed authority, reconciles charges and verifies restore before explicit recovery. No automatic replay or public incident upload.

Review dependencies, install scripts, licenses, native builds and network preflight. Pin lockfile and action SHAs, use read-only CI permissions, no secrets or paid providers in PR jobs. Audit dependencies, scan changes and history for secrets and run static analysis. Require human review of security-sensitive decisions before release. Document blocked capabilities and residual risk in each report.
