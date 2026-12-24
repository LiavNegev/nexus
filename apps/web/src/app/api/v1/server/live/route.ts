import { DockerError, getContainer } from "@panel/core/docker";
import type { LivePoint } from "@panel/core/server-live";
import { z } from "zod";
import { jsonError, notFoundResponse } from "@/lib/http";
import { watchLive } from "@/lib/server-live";
import { withServerAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 15_000;
/** Then the client connects again, which checks the session and the role again. */
const MAX_STREAM_MS = 30 * 60_000;
/** Same shape the allow-listed Docker proxy accepts for a container name or id. */
const query = z.object({ container: z.string().max(200).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/).optional() });

/** Server-sent events: `history` once, then a `sample` about every two seconds (ADR-028). */
export function GET(request: Request) {
  return withServerAdmin(async () => {
    const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return jsonError("invalid_query", 400);
    let name: string | null = null;
    if (parsed.data.container) {
      try {
        const container = await getContainer(parsed.data.container);
        if (!container) return notFoundResponse();
        name = container.name;
      } catch (error) {
        return jsonError("docker_error", error instanceof DockerError && error.status === 503 ? 503 : 502);
      }
    }

    const encoder = new TextEncoder();
    let send: (text: string) => void = () => {};
    const watch = watchLive(name, (point: LivePoint) => send(`event: sample\ndata: ${JSON.stringify(point)}\n\n`));
    if (!watch) return jsonError("too_many_streams", 429);

    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let done = false;
        send = (text) => {
          if (done) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            cleanup();
          }
        };
        const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
        const end = setTimeout(() => cleanup(), MAX_STREAM_MS);
        cleanup = () => {
          if (done) return;
          done = true;
          clearInterval(heartbeat);
          clearTimeout(end);
          watch.stop();
          request.signal.removeEventListener("abort", cleanup);
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
        request.signal.addEventListener("abort", cleanup);
        send(`retry: 2000\nevent: history\ndata: ${JSON.stringify({ points: watch.history })}\n\n`);
        // The client may have left while the container was looked up.
        if (request.signal.aborted) cleanup();
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      },
    });
  });
}
