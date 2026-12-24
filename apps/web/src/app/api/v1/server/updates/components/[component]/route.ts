import { z } from "zod";
import { notFoundResponse } from "@/lib/http";
import { actionLimited, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

const componentSchema = z.enum(["nexus", "cloudflared", "docker"]);

/** Runs detached on the host; the panel itself may restart meanwhile. */
export function POST(request: Request, { params }: { params: Promise<{ component: string }> }) {
  return withServerAdmin(async (user) => {
    const component = componentSchema.safeParse((await params).component);
    if (!component.success) return notFoundResponse();
    return actionLimited(request) ?? startHostJob(request, user, { segments: ["updates", "components", component.data], action: "server.update_component", target: `component:${component.data}` });
  });
}
