import { DockerError, getContainer, runContainerAction } from "@panel/core/docker";
import { NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/http";
import { CONTAINER_NAME } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

const actionSchema = z.enum(["start", "stop", "restart"]);

export function POST(request: Request, { params }: { params: Promise<{ name: string; action: string }> }) {
  return withServerAdmin(async (user) => {
    const { name, action: rawAction } = await params;
    const action = actionSchema.safeParse(rawAction);
    if (!action.success) return NextResponse.json({ error: "unknown_action" }, { status: 404 });
    if (!CONTAINER_NAME.test(name)) return NextResponse.json({ error: "not_found" }, { status: 404 });

    try {
      const container = await getContainer(name);
      if (!container) return NextResponse.json({ error: "not_found" }, { status: 404 });
      // Stopping the panel's own database or web server from inside the panel would lock you out.
      if (container.protected) return NextResponse.json({ error: "protected" }, { status: 403 });

      await runContainerAction(container.id, action.data);
      await audit(request, user.id, "server.container_action", `container:${container.name}`, { action: action.data });
      console.log(`[server] user ${user.id} ran ${action.data} on ${container.name}`);
      return NextResponse.json({ ok: true });
    } catch (error) {
      console.error(`[server] ${action.data} on ${name} failed:`, error);
      const status = error instanceof DockerError && error.status === 503 ? 503 : 502;
      return NextResponse.json({ error: "docker_error" }, { status });
    }
  });
}
