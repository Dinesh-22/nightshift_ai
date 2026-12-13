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

- [Start here](START_HERE.md) for the handoff and preflight.
- [Milestone sequence and acceptance map](plans/README.md)
- [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/ENGINEERING_DECISIONS.md)
- [Product and dashboard design](docs/design/PRODUCT_DESIGN.md)
- [Threat model](docs/security/THREAT_MODEL.md) and [security policy](docs/security/SECURITY_POLICY.md)
- [CLI and API contracts](docs/api/API_DESIGN.md)
- [Progress](PROGRESS.md) and [verification report](REPORT.md)
