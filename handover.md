# NightShift AI handover

The supported local workflow is a synthetic Git task. Initialize the demo, submit through the CLI or the dashboard, and read verified evidence from SQLite. The dashboard runs on the loopback service and uses the session token in memory. The project rationale explains the deterministic-first routing, spending controls, worker ownership, and independent verification. [Startup instructions](README.md) · [Project rationale](docs/PROJECT_RATIONALE.md) · [Routing policy](docs/MODEL_ROUTING.md)

A clean source rehearsal passed the frozen offline install, lint, formatting, typecheck, 81 tests, 28 integration tests, build, the Chromium workflow, and three storage process tests. The browser workflow covers policy narrowing, reconnect, cancellation, failed check evidence, keyboard focus, both themes, 320 px Settings reflow, session locking, and byte-identical Markdown across CLI and browser. [Verification report](REPORT.md)

M9 remains the active milestone for manual zoom and screen-reader acceptance. M10–M12 have implementation and evaluation checkpoints. Remaining release work includes artifact retention and integrity rechecks, disk exhaustion testing, an approved registry audit, a dedicated history secret scan, dependency review, and authorized delivery. Real repository execution and live providers require containment and capability preflight. Development-session token usage is unknown. [Active plan](plans/M9.md) · [Roadmap](plans/README.md) · [Security evidence](docs/security/RELEASE_EVIDENCE.md)

The dashboard scaffold and its dependency changes were present in the working tree before this session. Review them together with the completed work when preparing a delivery commit.
