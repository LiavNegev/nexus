import { z } from "zod";
import { readJson } from "@/lib/http";
import { actionLimited, askHost, PLAN_TIMEOUT_MS, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

type Context = { params: Promise<{ name: string }> };

const bodySchema = z.strictObject({ acceptWarnings: z.array(z.enum(["compose_changed", "backup_incomplete", "restarts_dependents"])).max(10) });

/** What the update would do, for the confirmation. */
export function GET(_request: Request, { params }: Context) {
  return withServerAdmin(async () => askHost("GET", ["updates", "containers", (await params).name], { timeoutMs: PLAN_TIMEOUT_MS }));
}

export function POST(request: Request, { params }: Context) {
  return withServerAdmin(async (user) => {
    const limited = actionLimited(request);
    if (limited) return limited;
    const { name } = await params;
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;
    return startHostJob(request, user, {
      segments: ["updates", "containers", name],
      body,
      action: "server.update_container",
      target: `container:${name.slice(0, 200)}`,
      meta: { acceptedWarnings: body.acceptWarnings.join(",") },
      timeoutMs: PLAN_TIMEOUT_MS,
    });
  });
}
