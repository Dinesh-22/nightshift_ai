import { expect, it, vi } from "vitest";
import {
  CodexJsonlDecoder,
  executeTextRequest,
  fixtureAdapter,
  type TextGrant,
  type TextTransport,
} from "../src/index.js";

const encode = (value: string) => new TextEncoder().encode(value);
const json = (value: object) => encode(JSON.stringify(value));
const line = (value: object) => encode(JSON.stringify(value) + "\n");

it("decodes fragmented JSONL without repeating cumulative usage or echoing raw content", () => {
  const codec = new CodexJsonlDecoder();
  const started = line({ type: "turn.started" });
  expect(codec.push(started.subarray(0, 9))).toEqual([]);
  expect(codec.push(started.subarray(9))).toEqual([{ type: "started" }]);
  expect(
    codec.push(
      line({ type: "item.completed", item: { text: "SECRET-DO-NOT-PRINT" } }),
    ),
  ).toEqual([{ type: "progress" }]);
  expect(
    codec.push(line({ type: "future.event", payload: "SECRET-DO-NOT-PRINT" })),
  ).toEqual([]);
  const receipt = line({
    type: "turn.completed",
    usage: {
      input_tokens: 243,
      cached_input_tokens: 120,
      output_tokens: 13,
      reasoning_output_tokens: 4,
    },
  });
  const reported = {
    kind: "reported",
    input: 243,
    cached: 120,
    output: 13,
    reasoning: 4,
  };
  expect(codec.push(receipt)).toEqual([{ type: "completed", usage: reported }]);
  expect(codec.push(receipt)).toEqual([]);
  expect(codec.finish(0)).toEqual({ outcome: "completed", usage: reported });
});

it("preserves unknown usage, rejects malformed data and bounds retained bytes", () => {
  const noUsage = new CodexJsonlDecoder();
  noUsage.push(json({ type: "turn.completed" }));
  expect(noUsage.finish(0)).toEqual({
    outcome: "completed",
    usage: { kind: "unknown" },
  });

  const invalid = new CodexJsonlDecoder();
  expect(
    invalid.push(encode('{"type":"turn.started","type":"turn.completed"}\n')),
  ).toEqual([{ type: "failed", code: "PROTOCOL" }]);
  expect(invalid.finish(0)).toEqual({
    outcome: "uncertain",
    usage: { kind: "unknown" },
  });

  expect(new CodexJsonlDecoder().push(new Uint8Array(65_537))).toEqual([
    { type: "failed", code: "PROTOCOL" },
  ]);
  expect(
    new CodexJsonlDecoder().push(new Uint8Array(4 * 1024 * 1024 + 1)),
  ).toEqual([{ type: "failed", code: "PROTOCOL" }]);
  expect(new CodexJsonlDecoder().finish(0)).toEqual({
    outcome: "uncertain",
    usage: { kind: "unknown" },
  });
});

it("rejects conflicting final usage and normalizes provider errors", () => {
  const codec = new CodexJsonlDecoder();
  codec.push(
    line({
      type: "turn.completed",
      usage: { input_tokens: 2, output_tokens: 5 },
    }),
  );
  expect(
    codec.push(
      line({
        type: "turn.completed",
        usage: { input_tokens: 3, output_tokens: 5 },
      }),
    ),
  ).toEqual([{ type: "failed", code: "PROTOCOL" }]);
  const failure = new CodexJsonlDecoder();
  expect(
    failure.push(line({ type: "turn.failed", error: { message: "private" } })),
  ).toEqual([{ type: "failed", code: "PROVIDER_FAILED" }]);
  expect(failure.finish(2)).toEqual({
    outcome: "failed",
    usage: { kind: "unknown" },
  });
});

const grant: TextGrant = {
  provider: "openai",
  auth: "api",
  model: "pinned-model",
  dataScope: "sanitized-run-metadata",
  enabled: true,
  transportVerified: true,
};
const request = {
  provider: "openai",
  model: "pinned-model",
  dataScope: "sanitized-run-metadata",
  operation: "summarize",
  prompt: "Summarize check outcomes",
  outputTokens: 200,
  timeoutMs: 20,
} as const;
const response = {
  model: "pinned-model",
  status: "completed",
  output: [
    {
      type: "message",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: '{"summary":"Checks passed"}' }],
    },
  ],
  usage: {
    input_tokens: 10,
    input_tokens_details: { cached_tokens: 2 },
    output_tokens: 9,
    output_tokens_details: { reasoning_tokens: 4 },
  },
};

it("maps a bounded Responses call, preserving usage by dimension", async () => {
  const send = vi.fn<TextTransport["send"]>().mockResolvedValue(json(response));
  const result = await executeTextRequest(
    request,
    grant,
    { send },
    new AbortController().signal,
  );
  expect(result).toEqual({
    outcome: "completed",
    summary: "Checks passed",
    usage: { kind: "reported", input: 10, output: 9, cached: 2, reasoning: 4 },
  });
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith(
    "/v1/responses",
    expect.objectContaining({
      store: false,
      tools: [],
      max_output_tokens: 200,
    }),
    expect.any(AbortSignal),
  );
});

it("validates configurable provider and scope before dispatch", async () => {
  const send = vi.fn<TextTransport["send"]>().mockResolvedValue(json(response));
  for (const patch of [
    { enabled: false },
    { model: "different" },
    { auth: "local" as const },
    { dataScope: "other" },
    { transportVerified: false },
  ]) {
    const result = await executeTextRequest(
      request,
      { ...grant, ...patch },
      { send },
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      outcome: "blocked",
      code: "CAPABILITY_BLOCKED",
    });
  }
  expect(send).not.toHaveBeenCalled();
});

it("distinguishes a local reply from mismatch, timeout and unconfirmed cancellation", async () => {
  const send = vi.fn<TextTransport["send"]>().mockResolvedValue(
    json({
      model: request.model,
      done: true,
      response: '{"summary":"Local"}',
      eval_count: 5,
      prompt_eval_count: 12,
    }),
  );
  expect(
    await executeTextRequest(
      { ...request, provider: "ollama" },
      { ...grant, provider: "ollama", auth: "local" },
      { send },
      new AbortController().signal,
    ),
  ).toMatchObject({
    outcome: "completed",
    usage: { kind: "reported", cached: null, reasoning: null },
  });
  expect(send).toHaveBeenCalledWith(
    "/api/generate",
    expect.objectContaining({ stream: false }),
    expect.any(AbortSignal),
  );

  send.mockResolvedValueOnce(json({ ...response, model: "unknown" }));
  expect(
    await executeTextRequest(
      request,
      grant,
      { send },
      new AbortController().signal,
    ),
  ).toMatchObject({ outcome: "uncertain", code: "MODEL_MISMATCH" });
  send.mockImplementation(() => new Promise(() => {}));
  expect(
    await executeTextRequest(
      { ...request, timeoutMs: 1 },
      grant,
      { send },
      new AbortController().signal,
    ),
  ).toMatchObject({ outcome: "uncertain", code: "REMOTE_STOP_UNCONFIRMED" });
  const controller = new AbortController();
  const pending = executeTextRequest(
    request,
    grant,
    { send },
    controller.signal,
  );
  controller.abort();
  expect(await pending).toMatchObject({
    outcome: "uncertain",
    code: "REMOTE_STOP_UNCONFIRMED",
  });
});

it("uses a separate verifier to reject an unchanged fixture candidate", async () => {
  const signal = new AbortController().signal;
  const fixture = fixtureAdapter("unmodified");
  const result = await fixture.produce(signal);
  expect(result.outcome).toBe("candidate");
  if (result.outcome !== "candidate") return;
  expect(
    await fixture.verify(result.candidateDigest, ["sum.regression"], signal),
  ).toMatchObject([{ outcome: "failed" }]);
});
