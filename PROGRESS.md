# NightShift AI progress

M0–M5 are complete. M6 SQLite storage and recovery is next.

- M0 delivery is `d73f8f5` on `codex/nightshift-mvp`.
- M1 uses the installed Node.js 22.17.1 and npm 10.9.2 with a reviewed frozen install. See [ADR-0011](docs/adr/0011-existing-node-toolchain.md).
- M1–M4 GitHub Actions passed. M5 has 65 passing tests and 14 integration cases. See [REPORT.md](REPORT.md).
- Read the latest milestone commit with `git log -1 --format=%h -- PROGRESS.md`.
- Continue from [M6](plans/M6.md). The process-local CLI simulation is available. Durable CLI execution and dashboard remain future work.
