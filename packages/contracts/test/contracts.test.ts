import { describe, expect, it } from "vitest";
import {
  decodeTask,
  errorV1,
  MAX_JSON_BYTES,
  parseStrictJson,
  taskV1,
} from "../src/index.js";

function encode(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

const fixture = {
  schemaVersion: 1,
  id: "sum-fix",
  title: "Correct integer addition",
  projectId: "demo",
  operation: "fixture.fix-sum",
  acceptance: ["sum.regression"],
  timeoutMs: 60_000,
  policyProfile: "offline",
};

describe("strict JSON boundary", () => {
  it.each([
    ['{"a":1,"\\u0061":2}', "DUPLICATE_KEY"],
    ['[{"a":1,"a":2}]', "DUPLICATE_KEY"],
    ['{"a":9007199254740993}', "UNSAFE_NUMBER"],
    ["[1e999]", "UNSAFE_NUMBER"],
    ["[", "INVALID_JSON"],
    [" ".repeat(MAX_JSON_BYTES + 1), "TOO_LARGE"],
  ])("rejects invalid input by code (%s)", (input, code) => {
    expect(parseStrictJson(encode(input))).toEqual({ ok: false, code });
  });

  it("isolates object keys and ignores structural characters inside strings", () => {
    expect(
      parseStrictJson(encode('[{"a":1},{"a":"text: {} [] 1e999"}]')),
    ).toEqual({
      ok: true,
      value: [{ a: 1 }, { a: "text: {} [] 1e999" }],
    });
  });

  it("rejects invalid UTF-8", () => {
    expect(parseStrictJson(Uint8Array.from([255]))).toEqual({
      ok: false,
      code: "INVALID_JSON",
    });
  });
});

describe("task contract", () => {
  it("normalizes defaults and round trips the wire document", () => {
    const normalized = { ...fixture, priority: 50, dependsOn: [] };
    expect(decodeTask(encode(JSON.stringify(fixture)))).toEqual({
      ok: true,
      value: normalized,
    });
    expect(taskV1.parse(normalized)).toEqual(normalized);
  });

  it.each([
    { schemaVersion: 2 },
    { timeoutMs: "60000" },
    { timeoutMs: 1_200_001 },
    { acceptance: ["sum.regression", "sum.regression"] },
    { cwd: "/var/tmp/repo" },
    { title: " Multiple\nlines" },
    { id: "../path" },
    { operation: "git push" },
    { dependsOn: ["sum-fix"] },
    { operation: "edit" },
    { operation: "summarize", goal: "", fileIds: ["file-1"] },
    { operation: "edit", goal: "Bounded edit", fileIds: ["../file"] },
  ])("rejects task variant %j", (patch) => {
    expect(
      decodeTask(encode(JSON.stringify({ ...fixture, ...patch }))),
    ).toEqual({
      ok: false,
      code: "INVALID_INPUT",
    });
  });

  it("accepts authorized file identifiers at the input boundary", () => {
    const editTask = {
      ...fixture,
      operation: "edit",
      goal: "Bounded edit",
      fileIds: ["file-1"],
    };
    expect(taskV1.safeParse(editTask).success).toBe(true);
  });
});

describe("error envelope", () => {
  const envelope = {
    schemaVersion: 1,
    error: {
      code: "INVALID_INPUT",
      message: "Invalid task",
      classification: "permanent",
      correlationId: "request-123",
      fields: ["projectId"],
    },
  };

  it("admits a public error with stable code and correlation ID", () => {
    expect(errorV1.parse(envelope)).toEqual(envelope);
  });

  it("rejects unknown codes and diagnostic payloads", () => {
    expect(
      errorV1.safeParse({
        ...envelope,
        error: { ...envelope.error, code: "OTHER" },
      }).success,
    ).toBe(false);
    expect(
      errorV1.safeParse({
        ...envelope,
        error: { ...envelope.error, stack: "private" },
      }).success,
    ).toBe(false);
  });
});
