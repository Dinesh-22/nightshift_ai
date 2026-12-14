# NightShift AI

NightShift AI is a local-first, budget-aware orchestrator for bounded software engineering tasks. The first deliverable is a verified offline CLI. A localhost dashboard follows once the CLI meets its acceptance criteria.

The CLI can run a synthetic Git worktree task offline, persist it in SQLite and reconstruct verification evidence. Real repository execution requires an approved containment profile.

Use Node.js 22.17.1 and npm 10.9.2. To verify the checked-out source:

```sh
npm ci --ignore-scripts
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:integration
npm run build
node apps/cli/dist/index.js doctor
node apps/cli/dist/index.js init --demo
node apps/cli/dist/index.js run <printed-task-file>
node apps/cli/dist/index.js report <printed-run-id>
```

## Run the local dashboard

After building, run `node apps/cli/dist/index.js init --demo` and then `npm run start --workspace @nightshift/server`. Open `http://127.0.0.1:4317` and paste the token from the private session file printed by the service. Queue a new synthetic task from **Task queue**. For disposable state, pass `--state <absolute-private-directory>` to the CLI and set `NIGHTSHIFT_STATE_DIR` to the same path for the server.

Run `NIGHTSHIFT_BROWSER=/path/to/chromium npm run test:e2e` after building to verify the browser workflow with an installed Chromium-based browser. Omit the override to use Playwright's installed Chromium. The test starts its own service on port 4317. After a build, `npm run test:storage-process` checks worker ownership across processes and `npm run benchmark` measures the local queue and journal.

- [Start here](START_HERE.md) for the handoff and preflight.
- [Project purpose and design rationale](docs/PROJECT_RATIONALE.md)
- [Milestone sequence and acceptance map](plans/README.md)
- [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/ENGINEERING_DECISIONS.md)
- [Product and dashboard design](docs/design/PRODUCT_DESIGN.md)
- [Threat model](docs/security/THREAT_MODEL.md) and [security policy](docs/security/SECURITY_POLICY.md)
- [CLI and API contracts](docs/api/API_DESIGN.md)
- [Progress](PROGRESS.md) and [verification report](REPORT.md)
