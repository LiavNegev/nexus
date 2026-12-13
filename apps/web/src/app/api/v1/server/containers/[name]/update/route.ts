import { queueAction, queueContainerUpdate } from "@panel/core/apps/store";
import { pullParams } from "@panel/core/container-recreate";
import { DockerError, getContainer } from "@panel/core/docker";
import { availableUpdates } from "@panel/core/image-updates-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { audit } from "@/lib/http";
import { withAdmin } from "@/lib/session";

/**
 * Queues an update for one container: the app agent pulls the newer image for the same tag and
 * recreates the container with its settings (apps/agent/src/container-update.ts). Store apps are
 * updated by the store's own job instead, so their Compose files stay the source of truth.
 * Answers 202 with the job id; GET /api/v1/apps/jobs/{jobId} reports progress.
 */
export function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  return withAdmin(async (user) => {
    const name = (await params).name;
    const db = getDb();
    try {
      const container = await getContainer(name);
      if (!container) return NextResponse.json({ error: "not_found" }, { status: 404 });
      // Recreating the panel's own containers from inside the panel would cut the branch it sits on.
      if (container.protected) return NextResponse.json({ error: "protected" }, { status: 403 });
      if (!(await availableUpdates(db, [container])).has(container.name)) return NextResponse.json({ error: "no_update" }, { status: 409 });

      const result = container.storeApp
        ? await queueAction(db, user.id, container.storeApp, "update")
        : pullParams(container.image)
          ? await queueContainerUpdate(db, user.id, container.name, { containerId: container.id, image: container.image })
          : ({ ok: false, error: "pinned" } as const);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });

      await audit(request, user.id, "server.container_update", `container:${container.name}`, { image: container.image, jobId: result.jobId });
      return NextResponse.json({ jobId: result.jobId }, { status: 202 });
    } catch (error) {
      console.error(`[server] queueing the update of ${name} failed:`, error);
      return NextResponse.json({ error: "docker_error" }, { status: error instanceof DockerError && error.status === 503 ? 503 : 502 });
    }
  });
}
