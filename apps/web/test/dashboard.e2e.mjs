import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import { workOwnedFixture } from "../../../packages/runtime/dist/index.js";
import { SqliteStore } from "../../../packages/storage/dist/index.js";

test("dashboard queues and verifies an offline task through the local service", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "nightshift-browser-"));
  const cli = ["apps/cli/dist/index.js", "--state", state];
  const serviceUrl = "http://127.0.0.1:4317";
  t.after(() => rm(state, { recursive: true, force: true }));
  execFileSync(process.execPath, [...cli, "init", "--demo"]);
  const server = spawn(process.execPath, ["apps/server/dist/index.js"], {
    env: { ...process.env, NIGHTSHIFT_STATE_DIR: state },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(server, "exit");
  try {
    const [startup] = await Promise.race([
      once(server.stdout, "data", {
        signal: globalThis.AbortSignal.timeout(5000),
      }),
      exited.then(() => {
        throw new Error("Loopback service exited before startup");
      }),
    ]);
    assert.match(String(startup), /NightShift is listening/);
    const session = (await readdir(state)).find((name) =>
      /^session-.*\.token$/.test(name),
    );
    assert.ok(session);
    const token = (await readFile(join(state, session), "utf8")).trim();
    const executablePath = process.env.NIGHTSHIFT_BROWSER;
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {},
    );
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(serviceUrl);
      const unlock = page.getByLabel("Session token");
      await unlock.fill(token);
      await unlock.press("Enter");
      await page.getByRole("link", { name: "Task queue", exact: true }).click();
      const newTask = page.getByRole("button", { name: "New task" });
      await expect(newTask).toBeEnabled();
      await newTask.press("Enter");
      await page.getByLabel("Task title").fill("Browser verification");
      await page.getByRole("button", { name: "Save draft" }).press("Enter");
      await page.getByRole("button", { name: "Review" }).press("Enter");
      await page.getByRole("button", { name: "Queue task" }).press("Enter");
      await expect(
        page.getByRole("heading", { name: "Browser verification" }),
      ).toBeVisible();
      await expect(
        page.locator(".run-summary").getByText("Verified"),
      ).toBeVisible();
      await page.getByRole("tab", { name: "Verification" }).press("Enter");
      await expect(
        page.getByText("passed", { exact: true }).first(),
      ).toBeVisible();
      const downloadReady = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export report" }).press("Enter");
      const download = await downloadReady;
      const path = await download.path();
      assert.ok(path);
      const markdown = await readFile(path, "utf8");
      assert.match(markdown, /State: succeeded/);
      const runId = new globalThis.URL(page.url()).pathname.split("/").at(-1);
      const cliReport = execFileSync(
        process.execPath,
        [...cli, "report", runId],
        { encoding: "utf8" },
      );
      assert.equal(markdown, cliReport);

      const queued = JSON.parse(
        execFileSync(
          process.execPath,
          [
            ...cli,
            "--json",
            "run",
            join(state, "demo-task.json"),
            "--queue-only",
          ],
          { encoding: "utf8" },
        ),
      );
      const eventsPath = `**/api/v1/runs/${queued.runId}/events`;
      await page.route(eventsPath, (route) => route.abort(), { times: 1 });
      await page.goto(`${serviceUrl}/runs/${queued.runId}`);
      await unlock.fill(token);
      await unlock.press("Enter");
      await expect(
        page.getByText("Connection interrupted.", { exact: false }),
      ).toBeVisible();
      await expect(page.getByText("live", { exact: true })).toBeVisible();
      const stop = page.getByRole("button", { name: "Stop", exact: true });
      await stop.press("Enter");
      const keepRunning = page.getByRole("button", { name: "Keep running" });
      await expect(keepRunning).toBeFocused();
      await keepRunning.press("Escape");
      await expect(stop).toBeFocused();
      await stop.press("Enter");
      await page
        .getByRole("button", { name: "Stop run", exact: true })
        .press("Enter");
      await expect(
        page.locator(".run-summary").getByText("Canceled"),
      ).toBeVisible();

      const failingTask = JSON.parse(
        await readFile(join(state, "demo-task.json"), "utf8"),
      );
      const failureFile = join(state, "failed-check.json");
      await writeFile(
        failureFile,
        JSON.stringify({
          ...failingTask,
          id: randomUUID(),
          title: "Failing verification",
        }),
      );
      const failed = JSON.parse(
        execFileSync(
          process.execPath,
          [...cli, "--json", "run", failureFile, "--queue-only"],
          { encoding: "utf8" },
        ),
      );
      const store = new SqliteStore(state);
      try {
        const result = await workOwnedFixture(
          store,
          failed.runId,
          globalThis.AbortSignal.timeout(5000),
          async () => false,
        );
        assert.ok(result.ok);
        assert.equal(result.value.state, "failed");
      } finally {
        store.close();
      }
      await page.getByRole("link", { name: "Reports", exact: true }).click();
      await page.getByRole("link", { name: /Failing verification/ }).click();
      await page.getByRole("tab", { name: "Verification" }).press("Enter");
      await expect(
        page.getByRole("tabpanel").getByText("failed", { exact: true }),
      ).toBeVisible();

      await page.getByRole("link", { name: "Policies", exact: true }).click();
      await page.getByLabel("Attempt timeout (ms)").fill("40000");
      await page.getByRole("button", { name: "Save limits" }).press("Enter");
      await expect(page.getByText(/Revision 2/)).toBeVisible();
      execFileSync(
        process.execPath,
        ["apps/cli/dist/index.js", "init", "--demo"],
        {
          env: { ...process.env, NIGHTSHIFT_STATE_DIR: state },
        },
      );
      await page.reload();
      await unlock.fill(token);
      await unlock.press("Enter");
      await expect(page.getByLabel("Attempt timeout (ms)")).toHaveValue(
        "40000",
      );

      await page.getByRole("link", { name: "Settings" }).click();
      for (const theme of ["light", "dark"]) {
        await page.getByLabel("Theme").selectOption(theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        assert.deepEqual(
          (await new AxeBuilder({ page }).analyze()).violations.map(
            ({ id }) => id,
          ),
          [],
        );
      }
      await page.setViewportSize({ width: 320, height: 720 });
      assert.ok(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
      );
      await page
        .getByRole("main")
        .getByRole("button", { name: "Lock workspace" })
        .press("Enter");
      await expect(unlock).toBeVisible();
      assert.deepEqual(
        await page.evaluate(() => [
          Object.keys(globalThis.localStorage),
          globalThis.sessionStorage.length,
        ]),
        [["nightshift-theme"], 0],
      );
    } finally {
      await browser.close();
    }
  } finally {
    server.kill("SIGTERM");
    await exited;
  }
});
