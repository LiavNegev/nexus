import { DockerError, getContainer, streamContainerLogs } from "@panel/core/docker";
import { NextResponse } from "next/server";
import { withServerAdmin } from "@/lib/session";

/** Same shape the allow-listed Docker proxy accepts for a container name or id. */
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const MAX_TAIL = 1000;
const DEFAULT_TAIL = 300;

const textHeaders = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Recent log lines of a container as plain text (the viewer on the server page, ADR-001 admin-only).
 * `follow=true` keeps the response open and streams new lines until the browser disconnects.
 * Docker's stdout/stderr frame headers are already removed by streamContainerLogs.
 */
export function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  return withServerAdmin(async () => {
    const { name } = await params;
    if (!NAME.test(name)) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const query = new URL(request.url).searchParams;
    const requested = Number.parseInt(query.get("tail") ?? "", 10);
    const tail = Number.isFinite(requested) ? Math.min(Math.max(requested, 0), MAX_TAIL) : DEFAULT_TAIL;
    const follow = query.get("follow") === "true";

    try {
      const container = await getContainer(name);
      if (!container) return NextResponse.json({ error: "not_found" }, { status: 404 });
      const stream = await streamContainerLogs(container, { tail, follow, signal: follow ? request.signal : undefined });
      return new Response(stream, { headers: textHeaders });
    } catch (error) {
      console.error(`[server] logs of ${name} failed:`, error);
      return NextResponse.json({ error: "docker_error" }, { status: error instanceof DockerError && error.status === 503 ? 503 : 502 });
    }
  });
}
