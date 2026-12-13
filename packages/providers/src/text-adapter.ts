import { parseStrictJson } from "@nightshift/contracts";
import { z } from "zod";
import { tokenCount, unknownUsage, usage, type TokenUsage } from "./usage.js";

type Provider = "ollama" | "openai";
type Auth = "local" | "api";
type Reply =
  | { outcome: "completed"; summary: string; usage: TokenUsage }
  | {
      outcome: "blocked" | "failed" | "uncertain";
      code: string;
      usage: TokenUsage;
    };

interface TextRequest {
  readonly provider: Provider;
  readonly model: string;
  readonly dataScope: string;
  readonly operation: "summarize";
  readonly prompt: string;
  readonly outputTokens: number;
  readonly timeoutMs: number;
}

export interface TextGrant {
  readonly enabled: boolean;
  readonly provider: Provider;
  readonly auth: Auth;
  readonly model: string;
  readonly dataScope: string;
  readonly transportVerified: boolean;
}

export interface TextTransport {
  send(
    path: "/api/generate" | "/v1/responses",
    payload: Readonly<Record<string, unknown>>,
    signal: AbortSignal,
  ): Promise<Uint8Array>;
}

const summary = z.strictObject({ summary: z.string().min(1).max(4096) });
const ollamaReply = z.object({
  model: z.string(),
  done: z.literal(true),
  done_reason: z.string().optional(),
  response: z.string(),
  prompt_eval_count: tokenCount.optional(),
  eval_count: tokenCount.optional(),
});
const openAiReply = z.object({
  model: z.string(),
  status: z.literal("completed"),
  output: z
    .array(
      z.object({
        type: z.string(),
        role: z.string().optional(),
        status: z.string().optional(),
        content: z
          .array(z.object({ type: z.string(), text: z.string().optional() }))
          .optional(),
      }),
    )
    .max(8),
  usage: z
    .object({
      input_tokens: tokenCount,
      output_tokens: tokenCount,
      input_tokens_details: z.object({ cached_tokens: tokenCount }).optional(),
      output_tokens_details: z
        .object({ reasoning_tokens: tokenCount })
        .optional(),
    })
    .optional()
    .catch(undefined),
});

function reject(
  outcome: "blocked" | "failed" | "uncertain",
  code: string,
  reported = unknownUsage,
): Reply {
  return { outcome, code, usage: reported };
}

function decodeSummary(text: string, reported: TokenUsage): Reply {
  const parsed = parseStrictJson(new TextEncoder().encode(text));
  if (!parsed.ok) return reject("failed", "INVALID_OUTPUT", reported);
  const value = summary.safeParse(parsed.value);
  return value.success
    ? { outcome: "completed", summary: value.data.summary, usage: reported }
    : reject("failed", "INVALID_OUTPUT", reported);
}

export function normalizeTextReply(
  provider: Provider,
  expectedModel: string,
  input: Uint8Array,
): Reply {
  const parsed = parseStrictJson(input);
  if (!parsed.ok) return reject("uncertain", "PROVIDER_PROTOCOL");
  if (provider === "ollama") {
    const reply = ollamaReply.safeParse(parsed.value);
    if (!reply.success) return reject("uncertain", "PROVIDER_PROTOCOL");
    if (reply.data.model !== expectedModel)
      return reject("uncertain", "MODEL_MISMATCH");
    const a = reply.data.prompt_eval_count;
    const b = reply.data.eval_count;
    const reported =
      a === undefined || b === undefined
        ? unknownUsage
        : usage(a, b, null, null);
    if (reply.data.done_reason === "length")
      return reject("failed", "OUTPUT_LIMIT", reported);
    return decodeSummary(reply.data.response, reported);
  }

  const reply = openAiReply.safeParse(parsed.value);
  if (!reply.success) return reject("uncertain", "PROVIDER_PROTOCOL");
  if (reply.data.model !== expectedModel)
    return reject("uncertain", "MODEL_MISMATCH");
  const counts = reply.data.usage;
  const reported = counts
    ? usage(
        counts.input_tokens,
        counts.output_tokens,
        counts.input_tokens_details?.cached_tokens ?? null,
        counts.output_tokens_details?.reasoning_tokens ?? null,
      )
    : unknownUsage;
  const messages = reply.data.output.filter(
    (item) => item.type !== "reasoning",
  );
  const message = messages[0];
  const content = message?.content?.[0];
  if (
    messages.length !== 1 ||
    message?.type !== "message" ||
    message.role !== "assistant" ||
    message.status !== "completed" ||
    message.content?.length !== 1 ||
    content?.type !== "output_text" ||
    content.text === undefined
  )
    return reject("failed", "INVALID_OUTPUT", reported);
  return decodeSummary(content.text, reported);
}

const summaryJsonSchema = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
  additionalProperties: false,
};

export async function executeTextRequest(
  request: TextRequest,
  grant: TextGrant,
  transport: TextTransport,
  signal: AbortSignal,
): Promise<Reply> {
  if (
    !grant.enabled ||
    !grant.transportVerified ||
    grant.provider !== request.provider ||
    grant.auth !== (request.provider === "ollama" ? "local" : "api") ||
    grant.model !== request.model ||
    grant.dataScope !== request.dataScope ||
    request.operation !== "summarize"
  ) {
    return reject("blocked", "CAPABILITY_BLOCKED");
  }
  if (
    !Number.isSafeInteger(request.outputTokens) ||
    request.outputTokens < 1 ||
    request.outputTokens > 4096 ||
    !Number.isSafeInteger(request.timeoutMs) ||
    request.timeoutMs < 1 ||
    request.timeoutMs > 1_200_000 ||
    !request.prompt ||
    Buffer.byteLength(request.prompt) > 16_384 ||
    !request.model ||
    !request.dataScope
  ) {
    return reject("blocked", "INVALID_INPUT");
  }
  if (signal.aborted) return reject("blocked", "CANCELED");

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, request.timeoutMs);
  let release = () => {};
  const stopped = new Promise<Reply>((resolve) => {
    const notify = () =>
      resolve(reject("uncertain", "REMOTE_STOP_UNCONFIRMED"));
    controller.signal.addEventListener("abort", notify, { once: true });
    release = () => controller.signal.removeEventListener("abort", notify);
  });
  const { model, prompt, outputTokens } = request;
  try {
    const service =
      request.provider === "ollama"
        ? transport.send(
            "/api/generate",
            {
              model,
              prompt,
              stream: false,
              format: summaryJsonSchema,
              options: { num_ctx: 8192, num_predict: outputTokens },
            },
            controller.signal,
          )
        : transport.send(
            "/v1/responses",
            {
              model,
              input: prompt,
              store: false,
              stream: false,
              tools: [],
              max_output_tokens: outputTokens,
              text: {
                format: {
                  type: "json_schema",
                  name: "summary",
                  strict: true,
                  schema: summaryJsonSchema,
                },
              },
            },
            controller.signal,
          );
    return await Promise.race([
      service.then((reply) =>
        normalizeTextReply(request.provider, model, reply),
      ),
      stopped,
    ]);
  } catch {
    return reject("uncertain", "REMOTE_RESULT_UNCONFIRMED");
  } finally {
    clearTimeout(timer);
    release();
    signal.removeEventListener("abort", abort);
  }
}
