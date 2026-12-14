import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteStore } from "@nightshift/storage";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildServer } from "../src/app.js";
import { devOrigin, origin } from "../src/security.js";

const host = "127.0.0.1:4317";
const token = "only-a-synthetic-test-token";
const read = { host, authorization: `Bearer ${token}` };
const write = {
  ...read,
  origin,
  "content-type": "application/json",
  "idempotency-key": randomUUID(),
};
const fixture = {
  schemaVersion: 1,
  id: "add-numbers",
  title: "Correct integer addition",
  projectId: "demo",
  operation: "fixture.fix-sum",
  acceptance: ["sum.regression"],
  timeoutMs: 30_000,
  policyProfile: "offline",
};

let directory: string;
let store: SqliteStore;
let app: Awaited<ReturnType<typeof buildServer>>;
let now: number;
beforeEach(async () => {
  now = Date.now();
  directory = await mkdtemp(join(tmpdir(), "nightshift-http-"));
  store = new SqliteStore(directory);
  store.enrollFixture("demo", {
    run: {
      revision: 1,
      maxAttempts: 2,
      runTimeoutMs: 120_000,
      attemptTimeoutMs: 60_000,
    },
    profile: "offline",
    operations: ["fixture.fix-sum"],
    checks: ["sum.regression"],
  });
  app = await buildServer({
    store,
    session: { token, expiresAt: now + 60_000 },
    now: () => now,
  });
});
afterEach(async () => {
  await app?.close();
  store.close();
  await rm(directory, { recursive: true, force: true });
});

it("rejects foreign origins, unexpected Host, proxy headers and expired or missing tokens", async () => {
  for (const [headers, status] of [
    [{ host }, 401],
    [{ ...read, host: "malicious.invalid" }, 403],
    [{ ...read, origin: "https://malicious.invalid" }, 403],
    [{ ...read, "x-forwarded-host": host }, 403],
    [{ ...read, "sec-fetch-site": "cross-site" }, 403],
  ] as const) {
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/health", headers }))
        .statusCode,
    ).toBe(status);
  }
  const allowed = await app.inject({
    method: "GET",
    url: "/api/v1/health",
    headers: read,
  });
  expect(allowed.statusCode).toBe(200);
  expect(allowed.headers["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  now += 60_000;
  expect(
    (await app.inject({ method: "GET", url: "/api/v1/health", headers: read }))
      .statusCode,
  ).toBe(401);
});

it("accepts the development browser origin only when selected for the service", async () => {
  const devHeaders = {
    ...write,
    origin: devOrigin,
    host: new URL(devOrigin).host,
  };
  const localhostHeaders = {
    ...devHeaders,
    host: "localhost:5173",
    origin: "http://localhost:5173",
  };
  const request = {
    method: "POST",
    url: "/api/v1/tasks",
    payload: fixture,
  } as const;
  expect(
    (await app.inject({ ...request, headers: devHeaders })).statusCode,
  ).toBe(403);
  expect(
    (await app.inject({ ...request, headers: localhostHeaders })).statusCode,
  ).toBe(403);

  const devApp = await buildServer({
    store,
    session: { token, expiresAt: now + 60_000 },
    now: () => now,
    browserOrigin: devOrigin,
  });
  try {
    expect(
      (await devApp.inject({ ...request, headers: { ...devHeaders, origin } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await devApp.inject({ ...request, headers: devHeaders })).statusCode,
    ).toBe(201);
    expect(
      (
        await devApp.inject({
          ...request,
          headers: { ...localhostHeaders, origin: devOrigin },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await devApp.inject({
          ...request,
          headers: { ...localhostHeaders, "idempotency-key": randomUUID() },
          payload: { ...fixture, id: "localhost-task" },
        })
      ).statusCode,
    ).toBe(201);
  } finally {
    await devApp.close();
  }
});

it("parses untrusted JSON strictly and requires a same-origin idempotent write", async () => {
  const url = "/api/v1/tasks";
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: { ...read, "content-type": "application/json" },
        payload: fixture,
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: { ...read, origin },
        payload: "x",
      })
    ).statusCode,
  ).toBe(415);
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: { ...read, origin, "content-type": "application/json" },
        payload: fixture,
      })
    ).statusCode,
  ).toBe(428);
  const invalid = JSON.stringify(fixture).replace(
    '"id":"add-numbers"',
    '"id":"add-numbers","id":"other"',
  );
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: write,
        payload: invalid,
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: write,
        payload: { ...fixture, command: "no" },
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers: write,
        payload: JSON.stringify({ ...fixture, title: "x".repeat(65_536) }),
      })
    ).statusCode,
  ).toBe(413);
});

it("replays a mutation and delivers a terminal SSE suffix from SQLite", async () => {
  const task = await app.inject({
    method: "POST",
    url: "/api/v1/tasks",
    headers: write,
    payload: fixture,
  });
  expect(task.statusCode).toBe(201);
  const submit = {
    method: "POST",
    url: "/api/v1/runs",
    headers: { ...write, "idempotency-key": randomUUID() },
    payload: { taskId: fixture.id, projectRevision: 1 },
  } as const;
  const submitted = await app.inject(submit);
  expect(submitted.statusCode).toBe(202);
  const id = submitted.json<{ data: { id: string } }>().data.id;
  expect((await app.inject(submit)).json()).toEqual(submitted.json());
  expect(
    (
      await app.inject({
        ...submit,
        payload: { ...submit.payload, taskId: "different" },
      })
    ).statusCode,
  ).toBe(409);
  expect(store.status(id)?.attemptCount).toBe(0);
  const url = `/api/v1/runs/${id}`;
  const stale = await app.inject({
    method: "POST",
    url: url + "/stop",
    headers: { ...write, "if-match": '"2"' },
    payload: {},
  });
  expect(stale.statusCode).toBe(412);
  const stop = await app.inject({
    method: "POST",
    url: url + "/stop",
    headers: { ...write, "if-match": '"1"' },
    payload: {},
  });
  expect(stop.statusCode).toBe(202);
  expect(store.status(id)?.state).toBe("canceled");
  expect(
    (
      await app.inject({
        method: "GET",
        url: url + "/events",
        headers: { host },
      })
    ).statusCode,
  ).toBe(401);
  const stream = await app.inject({
    method: "GET",
    url: url + "/events",
    headers: { ...read, "last-event-id": "1" },
  });
  expect(stream.headers["content-type"]).toBe("text/event-stream");
  expect(stream.headers["x-nightshift-terminal"]).toBe("true");
  expect(stream.body).toContain("id: 2");
  expect(stream.body).not.toContain("id: 1");
  expect(stream.body).toContain('"state":"canceled"');
  const caughtUp = await app.inject({
    method: "GET",
    url: url + "/events",
    headers: { ...read, "last-event-id": "2" },
  });
  expect(caughtUp.headers["x-nightshift-terminal"]).toBe("true");
  expect(caughtUp.body).not.toContain("data:");
  const openapi = await app.inject({
    method: "GET",
    url: "/api/v1/openapi.json",
    headers: read,
  });
  expect(openapi.statusCode).toBe(200);
  expect(openapi.json()).toHaveProperty("openapi", "3.1.0");
});

it("narrows an offline policy and denies browser privilege expansion", async () => {
  const url = "/api/v1/projects/demo/budget";
  const update = await app.inject({
    method: "PUT",
    url,
    headers: { ...write, "if-match": '"1"' },
    payload: { timeoutMs: 40_000 },
  });
  expect(update.statusCode).toBe(200);
  expect(store.projects()[0]?.policy.run.attemptTimeoutMs).toBe(40_000);
  const expand = await app.inject({
    method: "PUT",
    url,
    headers: { ...write, "if-match": '"2"', "idempotency-key": randomUUID() },
    payload: { timeoutMs: 60_000 },
  });
  expect(expand.statusCode).toBe(403);
});
