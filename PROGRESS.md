# NightShift AI progress

M0 architecture, M1 workspace/contracts and M2 domain/transitions are complete. M3 is next.

- M0 delivery is `d73f8f5` on `codex/nightshift-mvp`.
- M1 uses the installed Node.js 22.17.1 and npm 10.9.2 with a reviewed frozen install. See [ADR-0011](docs/adr/0011-existing-node-toolchain.md).
- M1 is `6cc5f64`. Its GitHub Actions run passed. M2 has 42 passing local tests and 91.32% core branch coverage. See [REPORT.md](REPORT.md).
- Read the latest milestone commit with `git log -1 --format=%h -- PROGRESS.md`.
- Continue from [M3](plans/M3.md). The application CLI and dashboard arrive in later milestones.
