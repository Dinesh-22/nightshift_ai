import {
  lstat,
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { makeFixtureCandidate, verifyFixture } from "../src/index.js";

it("verifies the approved synthetic edit while preserving the original checkout", async () => {
  const directory = await mkdtemp(join(tmpdir(), "nightshift-owned-fixture-"));
  try {
    const signal = new AbortController().signal;
    const candidate = await makeFixtureCandidate(directory, signal);
    expect(
      await readFile(join(candidate.projectDirectory, "operation.txt"), "utf8"),
    ).toBe("subtract\n");
    expect(await verifyFixture(candidate, signal)).toBe(true);
    await writeFile(candidate.path, "subtract\n");
    expect(await verifyFixture(candidate, signal)).toBe(false);
    await unlink(candidate.path);
    const sentinel = join(directory, "sentinel");
    await writeFile(sentinel, "unchanged");
    await symlink(sentinel, candidate.path);
    await expect(verifyFixture(candidate, signal)).rejects.toThrow();
    expect(await readFile(sentinel, "utf8")).toBe("unchanged");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("honors an aborted fixture command without creating a Git checkout", async () => {
  const directory = await mkdtemp(join(tmpdir(), "nightshift-owned-fixture-"));
  try {
    const controller = new AbortController();
    controller.abort();
    await expect(
      makeFixtureCandidate(directory, controller.signal),
    ).rejects.toMatchObject({ code: "STOPPED" });
    expect((await lstat(directory)).isDirectory()).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
