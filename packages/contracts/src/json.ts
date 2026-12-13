export const MAX_JSON_BYTES = 64 * 1024;

type JsonIssue =
  "TOO_LARGE" | "INVALID_JSON" | "DUPLICATE_KEY" | "UNSAFE_NUMBER";
export type JsonResult =
  { ok: true; value: unknown } | { ok: false; code: JsonIssue };

function findAmbiguousToken(text: string): JsonIssue | undefined {
  // JSON.parse has already checked the grammar. This pass detects information lost by parsing.
  const tokens =
    /"(?:[^"\\]|\\[\s\S])*"(?<key>\s*:)?|[{}[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const frames: (Set<string> | null)[] = [];

  for (const token of text.matchAll(tokens)) {
    const match = token[0];
    switch (match[0]) {
      case "{":
        frames.push(new Set());
        break;
      case "[":
        frames.push(null);
        break;
      case "}":
      case "]":
        frames.pop();
        break;
      case '"': {
        const delimiter = token.groups?.key;
        if (delimiter === undefined) break;
        const keys = frames.at(-1);
        const key: unknown = JSON.parse(match.slice(0, -delimiter.length));
        if (typeof key !== "string" || keys == null) return "INVALID_JSON";
        if (keys.has(key)) return "DUPLICATE_KEY";
        keys.add(key);
        break;
      }
      default: {
        const value = Number(match);
        if (
          !Number.isFinite(value) ||
          Math.abs(value) > Number.MAX_SAFE_INTEGER
        ) {
          return "UNSAFE_NUMBER";
        }
      }
    }
  }
}

export function parseStrictJson(input: Uint8Array): JsonResult {
  if (input.byteLength > MAX_JSON_BYTES)
    return { ok: false, code: "TOO_LARGE" };

  let text: string;
  let value: unknown;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
    value = JSON.parse(text);
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }

  const code = findAmbiguousToken(text);
  return code === undefined ? { ok: true, value } : { ok: false, code };
}
