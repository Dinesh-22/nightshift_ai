# NightShift AI progress

M0–M3 are complete. M4 routing and budget is next.

- M0 delivery is `d73f8f5` on `codex/nightshift-mvp`.
- M1 uses the installed Node.js 22.17.1 and npm 10.9.2 with a reviewed frozen install. See [ADR-0011](docs/adr/0011-existing-node-toolchain.md).
- M1 is `6cc5f64`. M2 is `a424d05`. M3 has 49 passing tests including seven integration cases. See [REPORT.md](REPORT.md).
- Read the latest milestone commit with `git log -1 --format=%h -- PROGRESS.md`.
- Continue from [M4](plans/M4.md). The process-local CLI simulation is available. Durable CLI execution and dashboard remain future work.
