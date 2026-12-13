import { parseStrictJson, MAX_JSON_BYTES } from "@nightshift/contracts";
import { z } from "zod";
import { tokenCount, unknownUsage, usage, type TokenUsage } from "./usage.js";

export const CODEX_FIXTURE_VERSION = "0.177.4";
const MAX_STREAM_BYTES = 4 * 1024 * 1024;
const envelope = z.object({
  type: z.string().max(96),
  usage: z.unknown().optional(),
});
const turnUsage = z.object({
  input_tokens: tokenCount,
  output_tokens: tokenCount,
  cached_input_tokens: tokenCount.optional(),
  reasoning_output_tokens: tokenCount.optional(),
});

export type CodexEvent =
  | { readonly type: "started" | "progress" }
  | { readonly type: "completed"; readonly usage: TokenUsage }
  | { readonly type: "failed"; readonly code: "PROTOCOL" | "PROVIDER_FAILED" };

type StreamResult =
  | { readonly outcome: "completed"; readonly usage: TokenUsage }
  | { readonly outcome: "failed" | "uncertain"; readonly usage: TokenUsage };

export class CodexJsonlDecoder {
  readonly #line = new Uint8Array(MAX_JSON_BYTES);
  #length = 0;
  #seen = 0;
  #stopped = false;
  #usage: TokenUsage | null = null;
  #failure: "PROTOCOL" | "PROVIDER_FAILED" | null = null;

  push(chunk: Uint8Array): readonly CodexEvent[] {
    if (this.#stopped) return [];
    if (chunk.length > MAX_STREAM_BYTES - this.#seen)
      return this.#fail("PROTOCOL");
    this.#seen += chunk.length;
    const events: CodexEvent[] = [];
    for (const byte of chunk) {
      if (byte === 10) {
        events.push(...this.#decodeLine());
        if (this.#stopped) break;
      } else {
        if (this.#length === this.#line.length) {
          events.push(...this.#fail("PROTOCOL"));
          break;
        }
        this.#line[this.#length++] = byte;
      }
    }
    return events;
  }

  finish(exitCode: number | null): StreamResult {
    if (!this.#stopped && this.#length > 0) this.#decodeLine();
    this.#stopped = true;
    const reported = this.#usage ?? unknownUsage;
    if (this.#failure === "PROTOCOL" || exitCode === null)
      return { outcome: "uncertain", usage: reported };
    if (this.#failure === "PROVIDER_FAILED" || exitCode !== 0)
      return { outcome: "failed", usage: reported };
    if (this.#usage === null)
      return { outcome: "uncertain", usage: unknownUsage };
    return { outcome: "completed", usage: reported };
  }

  #fail(code: "PROTOCOL" | "PROVIDER_FAILED"): readonly CodexEvent[] {
    this.#failure = code;
    this.#stopped = true;
    return [{ type: "failed", code }];
  }

  #decodeLine(): readonly CodexEvent[] {
    const length = this.#length;
    this.#length = 0;
    if (length === 0) return [];
    const decoded = parseStrictJson(this.#line.subarray(0, length));
    if (!decoded.ok) return this.#fail("PROTOCOL");
    const event = envelope.safeParse(decoded.value);
    if (!event.success) return this.#fail("PROTOCOL");

    switch (event.data.type) {
      case "turn.started":
        return [{ type: "started" }];
      case "item.started":
      case "item.completed":
      case "item.updated":
        return [{ type: "progress" }];
      case "turn.failed":
      case "error":
        return this.#fail("PROVIDER_FAILED");
      case "turn.completed": {
        const parsed = turnUsage.safeParse(event.data.usage);
        const next = parsed.success
          ? usage(
              parsed.data.input_tokens,
              parsed.data.output_tokens,
              parsed.data.cached_input_tokens ?? null,
              parsed.data.reasoning_output_tokens ?? null,
            )
          : unknownUsage;
        if (this.#usage !== null) {
          if (JSON.stringify(next) !== JSON.stringify(this.#usage))
            return this.#fail("PROTOCOL");
          return [];
        }
        this.#usage = next;
        return [{ type: "completed", usage: next }];
      }
      default:
        return [];
    }
  }
}
