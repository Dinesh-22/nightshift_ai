import { createHash, randomUUID } from "node:crypto";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import swagger from "@fastify/swagger";
import staticFiles from "@fastify/static";
import { resourceId, taskV1 } from "@nightshift/contracts";
import { workOwnedFixture } from "@nightshift/runtime";
import type { SqliteStore, StorageResult } from "@nightshift/storage";
import { z } from "zod";
import { apiError, origin, protect, type Session } from "./security.js";
import { makeStreams } from "./stream.js";

const api = "/api/v1";
const budget = {
  mode: { kind: "offline" },
  maxCloud: 0,
  maxPremium: 0,
} as const;
const idParams = z.object({ id: resourceId });
const submitV1 = z.strictObject({
  taskId: resourceId,
  projectRevision: z.number().int().positive(),
});
const empty = z.strictObject({});
const narrowPolicy = z.strictObject({
  timeoutMs: z.number().int().min(1).max(60_000).optional(),
  maxAttempts: z.number().int().min(1).max(3).optional(),
});
const updateProject = z.strictObject({ enabled: z.boolean() });
const offlineProvider = z.strictObject({
  routes: z.array(z.literal("deterministic")).length(1),
});

function wireBody(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    target: "draft-7",
    io: "input",
    unrepresentable: "any",
  });
}

interface Options {
  readonly store: SqliteStore;
  readonly session: Session;
  readonly now?: () => number;
  readonly execute?: boolean;
  readonly webRoot?: string;
}

export async function buildServer(options: Options) {
  const { store, session } = options;
  const now = options.now ?? Date.now;
  const app = Fastify({
    requestTimeout: 10_000,
    connectionTimeout: 0,
    bodyLimit: 65_536,
    ajv: {
      customOptions: {
        removeAdditional: false,
        coerceTypes: false,
        useDefaults: false,
      },
    },
    routerOptions: { maxParamLength: 64 },
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    http: { maxHeaderSize: 8192 },
  });
  app.server.headersTimeout = 10_000;
  protect(app, session, now);
  const streams = makeStreams(store, session, now);
  const controller = new AbortController();
  let worker: Promise<void> | undefined;
  let workerIssue = false;

  function kick(id: string): void {
    if (!options.execute || worker || controller.signal.aborted) return;
    worker = (async () => {
      for (
        let processed = 0;
        processed < 32 && !controller.signal.aborted;
        processed++
      ) {
        const result = await workOwnedFixture(store, id, controller.signal);
        if (!result.ok) break;
      }
    })()
      .catch(() => {
        workerIssue = true;
      })
      .finally(() => {
        worker = undefined;
      });
  }

  app.addHook("preClose", async () => {
    streams.close();
    controller.abort();
    await worker;
  });
  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "NightShift Local API", version: "1.0.0" },
      servers: [{ url: origin }],
      components: {
        securitySchemes: { session: { type: "http", scheme: "bearer" } },
      },
      security: [{ session: [] }],
    },
  });

  const send = (reply: FastifyReply, data: unknown, code = 200) =>
    reply.code(code).send({ schemaVersion: 1, data });
  const notFound = (req: FastifyRequest, rep: FastifyReply) =>
    apiError(req, rep, 404, "NOT_FOUND", "Resource not found.");
  const invalid = (req: FastifyRequest, rep: FastifyReply) =>
    apiError(req, rep, 400, "INVALID_INPUT", "Invalid request.");
  function failed(
    req: FastifyRequest,
    rep: FastifyReply,
    error: Exclude<StorageResult<unknown>, { ok: true }>,
  ) {
    switch (error.code) {
      case "NOT_FOUND":
        return notFound(req, rep);
      case "STALE_VERSION":
        return apiError(
          req,
          rep,
          412,
          "STALE_VERSION",
          "Reload the resource before retrying.",
        );
      case "STORE_BUSY":
        return apiError(req, rep, 503, "STORE_BUSY", "Local state is busy.");
      case "POLICY_DENIED":
        return apiError(
          req,
          rep,
          403,
          "POLICY_DENIED",
          "Project policy blocks this operation.",
        );
      default:
        return apiError(
          req,
          rep,
          409,
          "CONFLICT",
          "The current state conflicts with this request.",
        );
    }
  }
  function idFrom(req: FastifyRequest): string | undefined {
    return idParams.safeParse(req.params).data?.id;
  }
  function mutate<T>(
    req: FastifyRequest,
    rep: FastifyReply,
    body: T,
    scope: string,
    operation: () => StorageResult<string>,
    read: (id: string) => unknown,
    status: number,
  ) {
    const key = z.uuid().safeParse(req.headers["idempotency-key"]);
    if (!key.success)
      return apiError(
        req,
        rep,
        428,
        "PRECONDITION_REQUIRED",
        "A valid idempotency key is required.",
      );
    const digest = createHash("sha256")
      .update(JSON.stringify(body))
      .digest("hex");
    const result = store.idempotent(scope, key.data, digest, operation);
    if (!result.ok) return failed(req, rep, result);
    const data = read(result.value);
    return data === undefined ? notFound(req, rep) : send(rep, data, status);
  }

  function paged<T>(
    req: FastifyRequest,
    rep: FastifyReply,
    rows: readonly T[],
    key: (row: T) => string,
  ) {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(25),
        cursor: z
          .string()
          .regex(/^[a-zA-Z0-9_-]{1,256}$/)
          .optional(),
      })
      .safeParse(req.query);
    if (!query.success) return invalid(req, rep);
    const { limit, cursor } = query.data;
    let start = 0;
    if (cursor) {
      const decoded = Buffer.from(cursor, "base64url").toString("utf8");
      const index = rows.findIndex((row) => key(row) === decoded);
      if (index < 0) return invalid(req, rep);
      start = index + 1;
    }
    const page = rows.slice(start, start + limit);
    const last = page.at(-1);
    return rep.send({
      schemaVersion: 1,
      data: page,
      ...(last && start + page.length < rows.length
        ? { nextCursor: Buffer.from(key(last)).toString("base64url") }
        : {}),
    });
  }

  function taskView(id: string) {
    const task = store.task(id);
    if (!task) return;
    return {
      id: task.id,
      projectId: task.projectId,
      title: task.title,
      priority: task.priority,
      operation: task.operation,
      dependsOn: task.dependsOn,
      acceptance: task.acceptance,
      timeoutMs: task.timeoutMs,
      policyProfile: task.policyProfile,
    };
  }
  const projectView = (id: string) => store.projects().find((p) => p.id === id);
  function runView(id: string) {
    const report = store.report(id);
    if (!report) return;
    const run = report.snapshot;
    const task = store.task(run.taskId);
    return {
      ...run,
      projectId: task?.projectId ?? null,
      title: task?.title ?? run.taskId,
      simulation: true,
      allowedActions:
        run.state === "queued"
          ? ["pause", "stop"]
          : run.state === "paused"
            ? ["resume", "stop"]
            : run.finishedAtMs === null && run.reason !== "EXECUTION_UNCERTAIN"
              ? ["stop"]
              : [],
    };
  }

  app.get(api + "/health", (_req, rep) =>
    send(rep, {
      readiness: !workerIssue,
      simulation: true,
      worker: worker ? "busy" : "idle",
      blockedCapabilities: ["real_repository_execution", "live_providers"],
    }),
  );
  app.get(api + "/openapi.json", (_req, rep) => rep.send(app.swagger()));
  app.get(api + "/projects", (req, rep) =>
    paged(req, rep, store.projects(), (p) => p.id),
  );
  app.get(api + "/projects/:id", (req, rep) => {
    const id = idFrom(req);
    const project = id === undefined ? undefined : projectView(id);
    return project
      ? send(rep.header("etag", `"${project.revision}"`), project)
      : notFound(req, rep);
  });
  app.post(
    api + "/projects",
    {
      schema: {
        body: wireBody(
          z.strictObject({
            enrollmentId: resourceId,
            displayName: z.string().max(80),
          }),
        ),
      },
    },
    (req, rep) =>
      apiError(
        req,
        rep,
        403,
        "POLICY_DENIED",
        "Enroll the synthetic fixture using the CLI.",
      ),
  );
  app.get(api + "/projects/:id/providers", (req, rep) => {
    const id = idFrom(req);
    const project = id === undefined ? undefined : projectView(id);
    return project
      ? send(rep, {
          revision: project.revision,
          routes: [{ id: "deterministic", eligible: true, billing: "offline" }],
        })
      : notFound(req, rep);
  });
  app.get(api + "/projects/:id/budget", (req, rep) => {
    const id = idFrom(req);
    const project = id === undefined ? undefined : projectView(id);
    return project
      ? send(rep, {
          revision: project.revision,
          ...budget,
          timeoutMs: project.policy.run.attemptTimeoutMs,
          maxAttempts: project.policy.run.maxAttempts,
        })
      : notFound(req, rep);
  });

  const patchProject =
    (
      kind: "budget" | "project" | "providers",
      schema:
        typeof narrowPolicy | typeof updateProject | typeof offlineProvider,
    ) =>
    (req: FastifyRequest, rep: FastifyReply) => {
      const id = idFrom(req);
      const parsed = schema.safeParse(req.body);
      const version = req.headers["if-match"];
      if (!id || !parsed.success) return invalid(req, rep);
      if (typeof version !== "string" || !/^"\d+"$/.test(version))
        return apiError(
          req,
          rep,
          428,
          "PRECONDITION_REQUIRED",
          "Project revision is required.",
        );
      const revision = Number(version.slice(1, -1));
      return mutate(
        req,
        rep,
        parsed.data,
        `${kind}/${id}`,
        () => {
          const project = projectView(id);
          if (!project) return { ok: false, code: "NOT_FOUND" };
          if (project.revision !== revision)
            return { ok: false, code: "STALE_VERSION" };
          const patch = {
            ...("enabled" in parsed.data
              ? { enabled: parsed.data.enabled }
              : {}),
            ...("timeoutMs" in parsed.data &&
            parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
            ...("maxAttempts" in parsed.data &&
            parsed.data.maxAttempts !== undefined
              ? { maxAttempts: parsed.data.maxAttempts }
              : {}),
          };
          return store.changeFixturePolicy(id, revision, patch);
        },
        projectView,
        200,
      );
    };
  app.patch(
    api + "/projects/:id",
    { schema: { body: wireBody(updateProject) } },
    patchProject("project", updateProject),
  );
  app.put(
    api + "/projects/:id/providers",
    { schema: { body: wireBody(offlineProvider) } },
    patchProject("providers", offlineProvider),
  );
  app.put(
    api + "/projects/:id/budget",
    { schema: { body: wireBody(narrowPolicy) } },
    patchProject("budget", narrowPolicy),
  );

  app.get(api + "/tasks", (req, rep) =>
    paged(req, rep, store.tasks(), (t) => t.id),
  );
  app.get(api + "/tasks/:id", (req, rep) => {
    const id = idFrom(req);
    const value = id === undefined ? undefined : taskView(id);
    return value ? send(rep, value) : notFound(req, rep);
  });
  app.post(
    api + "/tasks",
    {
      schema: {
        body: wireBody(taskV1),
      },
    },
    (req, rep) => {
      const input = taskV1.safeParse(req.body);
      if (!input.success) return invalid(req, rep);
      return mutate(
        req,
        rep,
        input.data,
        "tasks",
        () => store.addDraft(input.data),
        taskView,
        201,
      );
    },
  );

  app.get(api + "/runs", (req, rep) =>
    paged(req, rep, store.runs(), (run) => run.id),
  );
  app.get(api + "/runs/:id", (req, rep) => {
    const id = idFrom(req);
    const run = id === undefined ? undefined : runView(id);
    return run
      ? send(rep.header("etag", `"${run.version}"`), run)
      : notFound(req, rep);
  });
  app.post(
    api + "/runs",
    { schema: { body: wireBody(submitV1) } },
    (req, rep) => {
      const input = submitV1.safeParse(req.body);
      if (!input.success) return invalid(req, rep);
      return mutate(
        req,
        rep,
        input.data,
        "runs",
        () => {
          const task = store.task(input.data.taskId);
          if (!task) return { ok: false, code: "NOT_FOUND" };
          if (
            projectView(task.projectId)?.revision !== input.data.projectRevision
          )
            return { ok: false, code: "STALE_VERSION" };
          const result = store.submit(task, randomUUID(), now(), budget);
          return result.ok ? { ok: true, value: result.value.id } : result;
        },
        (id) => {
          const run = runView(id);
          if (run?.state === "queued") kick(id);
          return run;
        },
        202,
      );
    },
  );
  for (const action of ["pause", "stop", "resume"] as const) {
    app.post(
      api + `/runs/:id/${action}`,
      { schema: { body: wireBody(empty) } },
      (req, rep) => {
        const id = idFrom(req);
        const version = req.headers["if-match"];
        if (!id || !empty.safeParse(req.body).success) return invalid(req, rep);
        if (typeof version !== "string" || !/^"\d+"$/.test(version))
          return apiError(
            req,
            rep,
            428,
            "PRECONDITION_REQUIRED",
            "Run version is required.",
          );
        const expectedVersion = Number(version.slice(1, -1));
        return mutate(
          req,
          rep,
          {},
          `runs/${id}/${action}`,
          () => {
            const run = store.status(id);
            if (!run) return { ok: false, code: "NOT_FOUND" };
            if (run.version !== expectedVersion)
              return { ok: false, code: "STALE_VERSION" };
            const transition = { expectedVersion, nowMs: now() };
            const result = store.action(
              id,
              action === "resume"
                ? {
                    ...transition,
                    type: action,
                    previousWorkResolved: true,
                    policyRevision: run.policy.revision,
                  }
                : { ...transition, type: action },
            );
            return result.ok ? { ok: true, value: id } : result;
          },
          (runId) => {
            const run = runView(runId);
            if (action === "resume" && run?.state === "queued") kick(runId);
            return run;
          },
          202,
        );
      },
    );
  }
  for (const field of ["usage", "checks", "report"] as const) {
    app.get(api + `/runs/:id/${field}`, (req, rep) => {
      const id = idFrom(req);
      const report = id === undefined ? undefined : store.report(id);
      if (!report) return notFound(req, rep);
      if (field === "report" && req.headers.accept?.includes("text/markdown")) {
        return rep
          .type("text/markdown; charset=utf-8")
          .send(
            `# Synthetic run\n\n- State: ${report.snapshot.state}\n- Attempts: ${report.snapshot.attemptCount}\n- Unknown usage: ${report.usage.unknown}\n\n## Checks\n\n` +
              report.checks
                .map((check) => `- ${check.check_id} · ${check.outcome}`)
                .join("\n") +
              "\n",
          );
      }
      return send(rep, field === "report" ? report : report[field]);
    });
  }
  app.get(api + "/runs/:id/events", (req, rep) => {
    const id = idFrom(req);
    return id ? streams.open(id, req, rep) : notFound(req, rep);
  });
  if (options.webRoot) {
    await app.register(staticFiles, {
      root: options.webRoot,
      wildcard: false,
      index: false,
    });
    app.get("/", (_req, rep) => rep.sendFile("index.html"));
    for (const page of [
      "/projects",
      "/tasks",
      "/runs/:id",
      "/policies",
      "/reports",
      "/reports/:id",
      "/settings",
    ]) {
      app.get(page, (_req, rep) => rep.sendFile("index.html"));
    }
  }
  app.setNotFoundHandler(notFound);
  return app;
}
