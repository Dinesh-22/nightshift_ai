# NightShift AI

NightShift AI is a local-first, budget-aware orchestrator for bounded software engineering tasks. The CLI and dashboard can run a synthetic Git worktree task offline, persist it in SQLite, and show the verification evidence.

## Start NightShift

On Linux with Git, Node.js 22.17.1, and npm 10.9.2, run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm start
```

Install dependencies once. On later launches, run `npm start`. Startup builds the app, prepares the demo project, and serves the React frontend and Fastify API together.

Open [http://127.0.0.1:4317](http://127.0.0.1:4317). Open the private session file printed in the terminal and paste its token into the dashboard. Go to **Task queue → New task** to try the offline demo. Stop the service with `Ctrl+C`.

The CLI and server use the same SQLite state directory. To use a different private directory, set `NIGHTSHIFT_STATE_DIR` to its absolute path before starting. Real repository execution and live providers require capability preflight.

If the default state location fails the permissions check, start with `NIGHTSHIFT_STATE_DIR="$HOME/.nightshift" npm start`. NightShift creates the private directory on first use.

## Stack and architecture

TypeScript and npm workspaces organize the project. The frontend uses React, Vite, Tailwind CSS, Radix UI, TanStack Query, and React Router. The backend uses Node.js, Fastify, Zod, and SQLite through better-sqlite3. Commander powers the CLI. Vitest and Playwright verify the runtime and browser workflows.

The CLI and Fastify API share one runtime and SQLite queue. The core package owns routing, budgets, and run transitions. The runtime coordinates execution and verification through storage and provider interfaces. Fastify serves the Vite build, accepts task commands over REST, and streams run progress to the browser using Server-Sent Events. [Architecture](docs/ARCHITECTURE.md)

## Verify

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:integration
npm run build
```

Run `NIGHTSHIFT_BROWSER=/path/to/chromium npm run test:e2e` after building to verify the browser workflow with an installed Chromium-based browser. Omit the override to use Playwright's installed Chromium. The test starts its own service on port 4317. After a build, `npm run test:storage-process` checks worker ownership across processes and `npm run benchmark` measures the local queue and journal.

- [Start here](START_HERE.md) for the handoff and preflight.
- [Project purpose and design rationale](docs/PROJECT_RATIONALE.md)
- [Milestone sequence and acceptance map](plans/README.md)
- [Engineering decisions](docs/ENGINEERING_DECISIONS.md)
- [Product and dashboard design](docs/design/PRODUCT_DESIGN.md)
- [Threat model](docs/security/THREAT_MODEL.md) and [security policy](docs/security/SECURITY_POLICY.md)
- [CLI and API contracts](docs/api/API_DESIGN.md)
- [Progress](PROGRESS.md) and [verification report](REPORT.md)
