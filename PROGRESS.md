# NightShift AI progress

M0–M6 are complete. M7 offline CLI acceptance is next.

- M0 delivery is `d73f8f5` on `codex/nightshift-mvp`.
- M1 uses the installed Node.js 22.17.1 and npm 10.9.2 with a reviewed frozen install. See [ADR-0011](docs/adr/0011-existing-node-toolchain.md).
- M1–M4 GitHub Actions passed. M6 has 72 passing tests, 21 integration cases and three separate-process smoke cases. See [REPORT.md](REPORT.md).
- Read the latest milestone commit with `git log -1 --format=%h -- PROGRESS.md`.
- Continue from [M7](plans/M7.md). The CLI persists synthetic runs and handles status and stop across invocations. Durable execution and the dashboard remain future work.
