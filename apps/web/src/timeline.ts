import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { eventSchema, type TimelineEvent } from "./api";

function parseFrame(frame: string): TimelineEvent | undefined {
  const line = frame.split("\n").find((entry) => entry.startsWith("data: "));
  if (!line) return;
  const data: unknown = JSON.parse(line.slice(6));
  return eventSchema.parse(data);
}

export function useTimeline(id: string, token: string) {
  const query = useQueryClient();
  const [events, setEvents] = useState<readonly TimelineEvent[]>([]);
  const [connection, setConnection] = useState<
    "connecting" | "live" | "closed" | "reconnecting"
  >("connecting");
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor = 0;
    let failures = 0;
    let terminal = false;
    async function connect() {
      try {
        const response = await fetch(
          `/api/v1/runs/${encodeURIComponent(id)}/events`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "Last-Event-ID": String(cursor),
            },
            signal: controller.signal,
            cache: "no-store",
          },
        );
        if (response.status === 401) {
          void query.invalidateQueries({ queryKey: ["run", id] });
          setConnection("closed");
          return;
        }
        if (!response.ok || !response.body) {
          if (response.status === 400 || response.status === 410) {
            cursor = 0;
            setEvents([]);
          }
          throw new Error("Stream unavailable");
        }
        setConnection("live");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            buffer += decoder.decode(chunk.value, { stream: true });
            if (buffer.length > 262_144)
              throw new Error("Stream frame too large");
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const item = parseFrame(frame);
              if (!item || item.seq <= cursor) continue;
              if (item.seq !== cursor + 1) {
                cursor = 0;
                setEvents([]);
                throw new Error("Event gap");
              }
              cursor = item.seq;
              failures = 0;
              terminal = [
                "succeeded",
                "failed",
                "canceled",
                "timed_out",
              ].includes(item.state);
              setEvents((prior) => [...prior.slice(-99), item]);
              void query.invalidateQueries({ queryKey: ["run", id] });
              void query.invalidateQueries({ queryKey: ["runs"] });
              void query.invalidateQueries({ queryKey: ["report", id] });
            }
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        if (
          terminal ||
          (cursor > 0 &&
            response.headers.get("x-nightshift-terminal") === "true")
        ) {
          setConnection("closed");
          return;
        }
        throw new Error("Stream closed");
      } catch {
        if (controller.signal.aborted) return;
        setConnection("reconnecting");
        const delay = Math.min(15_000, 1000 * 2 ** failures++);
        timer = setTimeout(() => {
          void connect();
        }, delay);
        void query.invalidateQueries({ queryKey: ["run", id] });
      }
    }
    void connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, token, query]);
  return { events, connection };
}
