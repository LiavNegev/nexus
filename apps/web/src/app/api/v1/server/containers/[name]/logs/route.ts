import { DockerError, getContainer, streamContainerLogs } from "@panel/core/docker";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/session";

const querySchema = z.object({
  tail: z.coerce.number().int().min(0).max(5000).default(300),
  follow: z.enum(["true", "false"]).default("false"),
  // Unix time in seconds (fractions allowed): a Live follow that reconnects asks only for what it missed.
  since: z.string().regex(/^\d{1,12}(\.\d{1,9})?$/).optional(),
});

/**
 * Plain-text log stream. With follow=true the response stays open until the client disconnects.
 * Errors come back as JSON with a short `detail`, so the log viewer can say what actually went wrong.
 */
export function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  // Server is a system module: admins only, like every other /server route.
  return withAdmin(async () => {
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return NextResponse.json({ error: "invalid_query", detail: query.error.issues[0]?.message }, { status: 400 });

    const name = (await params).name;
    try {
      const container = await getContainer(name);
      if (!container) return NextResponse.json({ error: "not_found", detail: `no container named ${name}` }, { status: 404 });
      const stream = await streamContainerLogs(container, {
        tail: query.data.tail,
        follow: query.data.follow === "true",
        since: query.data.since,
        signal: request.signal,
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          // no-transform: Next's gzip and Cloudflare would otherwise compress the stream, and a
          // compressor holds lines back until it has a full block, so Live follow would stall.
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
        },
      });
    } catch (error) {
      console.error(`[server] log stream for ${name} failed:`, error);
      const unreachable = error instanceof DockerError && error.status === 503;
      return NextResponse.json(
        { error: "docker_error", detail: error instanceof Error ? error.message.slice(0, 200) : String(error) },
        { status: unreachable ? 503 : 502 },
      );
    }
  });
}
