# NightShift AI progress

M0–M8 offline milestones are complete. M9 dashboard is active. The offline dashboard workflow and shared report passed a clean source rehearsal.

- M0 delivery is `d73f8f5` on `codex/nightshift-mvp`.
- M1 uses the installed Node.js 22.17.1 and npm 10.9.2 with a reviewed frozen install. See [ADR-0011](docs/adr/0011-existing-node-toolchain.md).
- M1–M6 GitHub Actions passed. M7 has 75 passing tests, 24 integration cases and three separate-process smoke cases. See [REPORT.md](REPORT.md).
- Read the latest milestone commit with `git log -1 --format=%h -- PROGRESS.md`.
- Continue with the remaining acceptance checks in [M9](plans/M9.md). The CLI verifies a synthetic Git worktree change and reports evidence from SQLite. Real-repository execution stays blocked pending containment.
