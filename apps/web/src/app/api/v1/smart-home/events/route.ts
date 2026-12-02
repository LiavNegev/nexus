import { toEntity } from "@panel/core/home-assistant/mapping";
import { getHomeAssistantForOwner } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import { subscribeToHa } from "@/lib/ha-hub";
import { notFound } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

/** Server-Sent Events: `event: state` with an Entity (actions for this caller's access). */
export function GET(request: Request) {
  return withModule(request, "smartHome", "view", async ({ access }) => {
    const ha = await getHomeAssistantForOwner(getDb(), access.ownerId);
    if (!ha) return notFound("not_configured");

    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let done = false;
        const send = (text: string) => {
          if (done) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            cleanup();
          }
        };
        const unsubscribe = subscribeToHa(
          ha,
          (change, isHidden) => {
            if (!change.newState || isHidden(change.entityId)) return;
            const entity = toEntity(change.newState, access.access);
            if (entity) send(`event: state\ndata: ${JSON.stringify(entity)}\n\n`);
          },
          () => cleanup(), // the shared connection was reset: end so the browser reconnects
        );
        const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
        cleanup = () => {
          if (done) return;
          done = true;
          clearInterval(heartbeat);
          unsubscribe();
          request.signal.removeEventListener("abort", cleanup);
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
        request.signal.addEventListener("abort", cleanup);
        send("retry: 5000\n: connected\n\n");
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
