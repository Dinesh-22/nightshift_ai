import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  MAX_JSON_BYTES,
  parseStrictJson,
  type ErrorV1,
} from "@nightshift/contracts";

export const origin = "http://127.0.0.1:4317";
export const devOrigin = "http://127.0.0.1:5173";
const devLocalhostOrigin = "http://localhost:5173";

export interface Session {
  readonly token: string;
  readonly expiresAt: number;
}

export function apiError(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: ErrorV1["error"]["code"],
  message: string,
) {
  return reply.code(status).send({
    schemaVersion: 1,
    error: {
      code,
      message,
      correlationId: request.id,
      classification:
        status === 429 || status === 503
          ? "retryable"
          : status === 401 || status === 403
            ? "policy_blocked"
            : "permanent",
    },
  });
}

export function protect(
  app: FastifyInstance,
  session: Session,
  now: () => number,
  browserOrigin = origin,
) {
  const localOrigins = new Map([[new URL(browserOrigin).host, browserOrigin]]);
  if (browserOrigin === devOrigin) {
    localOrigins.set(new URL(devLocalhostOrigin).host, devLocalhostOrigin);
  }
  const budgets = new Map<string, { window: number; count: number }>();
  function limit(name: string, maximum: number): boolean {
    const minute = Math.floor(now() / 60_000);
    const entry = budgets.get(name);
    if (entry?.window === minute) return ++entry.count <= maximum;
    budgets.set(name, { window: minute, count: 1 });
    return true;
  }

  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
    });
    const headers = request.headers;
    const requestOrigin = headers.host
      ? localOrigins.get(headers.host)
      : undefined;
    if (
      requestOrigin === undefined ||
      Object.keys(headers).some(
        (key) => key === "forwarded" || key.startsWith("x-forwarded-"),
      ) ||
      (headers.origin !== undefined && headers.origin !== requestOrigin) ||
      headers["sec-fetch-site"] === "cross-site"
    ) {
      return apiError(
        request,
        reply,
        403,
        "POLICY_DENIED",
        "Request origin is outside the local application.",
      );
    }
    if (!request.url.startsWith("/api/")) return;
    const candidate =
      typeof headers.authorization === "string" &&
      headers.authorization.startsWith("Bearer ")
        ? Buffer.from(headers.authorization.slice(7))
        : Buffer.alloc(0);
    const token = Buffer.from(session.token);
    if (
      now() >= session.expiresAt ||
      candidate.length !== token.length ||
      !timingSafeEqual(candidate, token)
    ) {
      if (!limit("unlock", 5))
        return apiError(
          request,
          reply,
          429,
          "RATE_LIMITED",
          "Wait before another unlock attempt.",
        );
      return apiError(
        request,
        reply,
        401,
        "UNAUTHORIZED",
        "Unlock the local session.",
      );
    }
    const safe = request.method === "GET" || request.method === "HEAD";
    if (!limit(safe ? "read" : "write", safe ? 120 : 30))
      return apiError(
        request,
        reply,
        429,
        "RATE_LIMITED",
        "Request limit reached.",
      );
    if (!safe && headers.origin !== requestOrigin)
      return apiError(
        request,
        reply,
        403,
        "POLICY_DENIED",
        "Writes require the local browser origin.",
      );
    if (
      !safe &&
      headers["content-type"]?.split(";")[0]?.trim() !== "application/json"
    ) {
      return apiError(
        request,
        reply,
        415,
        "INVALID_MEDIA",
        "Send a JSON request.",
      );
    }
  });

  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: MAX_JSON_BYTES },
    (_request, body, send) => {
      const result = parseStrictJson(
        typeof body === "string" ? Buffer.from(body) : body,
      );
      if (!result.ok) {
        const error = new Error("Invalid JSON");
        const statusCode = result.code === "TOO_LARGE" ? 413 : 400;
        send(Object.assign(error, { statusCode }));
        return;
      }
      send(null, result.value);
    },
  );
  app.setErrorHandler((cause, request, reply) => {
    const statusCode =
      cause && typeof cause === "object" && "statusCode" in cause
        ? cause.statusCode
        : undefined;
    if (statusCode === 413)
      return apiError(
        request,
        reply,
        413,
        "TOO_LARGE",
        "Request exceeds the size limit.",
      );
    if (statusCode === 415)
      return apiError(
        request,
        reply,
        415,
        "INVALID_MEDIA",
        "Send a JSON request.",
      );
    if (statusCode === 400)
      return apiError(
        request,
        reply,
        400,
        "INVALID_INPUT",
        "Request is invalid.",
      );
    return apiError(
      request,
      reply,
      500,
      "INTERNAL",
      "Local service could not complete the request.",
    );
  });
}
