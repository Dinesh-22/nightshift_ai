import type { ServerResponse } from "node:http";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { SqliteStore } from "@nightshift/storage";
import { apiError, type Session } from "./security.js";

export function makeStreams(
  store: SqliteStore,
  session: Session,
  now: () => number,
) {
  const active = new Set<ServerResponse>();
  return {
    close() {
      for (const stream of active) stream.end();
    },
    open(id: string, request: FastifyRequest, reply: FastifyReply) {
      const run = store.report(id);
      if (!run)
        return apiError(request, reply, 404, "NOT_FOUND", "Run not found.");
      if (active.size >= 4)
        return apiError(
          request,
          reply,
          429,
          "RATE_LIMITED",
          "Too many open streams.",
        );
      const header = request.headers["last-event-id"];
      const last = header === undefined ? "0" : header;
      if (
        typeof last !== "string" ||
        !/^\d{1,16}$/.test(last) ||
        !Number.isSafeInteger(Number(last)) ||
        Number(last) > run.snapshot.lastSeq
      ) {
        return apiError(
          request,
          reply,
          400,
          "INVALID_INPUT",
          "Invalid event cursor.",
        );
      }
      let cursor = Number(last);
      reply.hijack();
      const response = reply.raw;
      active.add(response);
      for (const [key, value] of Object.entries(reply.getHeaders())) {
        if (value !== undefined) response.setHeader(key, value);
      }
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
        "x-nightshift-terminal": String(run.snapshot.finishedAtMs !== null),
      });
      response.write(": connected\n\n");
      const heartbeat = setInterval(() => {
        if (!response.writableEnded) response.write(": heartbeat\n\n");
      }, 15_000);
      const events = setInterval(flush, 500);
      function flush() {
        if (response.writableEnded) return;
        if (now() >= session.expiresAt || response.writableLength > 262_144) {
          response.end();
          return;
        }
        try {
          for (const item of store.events(id, cursor)) {
            const payload = {
              schemaVersion: 1,
              runId: id,
              seq: item.seq,
              at: item.at,
              kind: item.kind,
              state: item.state,
              reason: null,
              attemptId: null,
            };
            response.write(
              `id: ${item.seq}\nevent: run\ndata: ${JSON.stringify(payload)}\n\n`,
            );
            cursor = item.seq;
            if (response.writableLength > 262_144) {
              response.end();
              return;
            }
          }
          if (store.status(id)?.finishedAtMs != null) response.end();
        } catch {
          response.end();
        }
      }
      response.once("close", () => {
        clearInterval(events);
        clearInterval(heartbeat);
        active.delete(response);
      });
      flush();
    },
  };
}
