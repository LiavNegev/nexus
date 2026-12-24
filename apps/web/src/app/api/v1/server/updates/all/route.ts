import { actionLimited, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

/** Every container with an update that needs no separate confirmation, one after another. */
export function POST(request: Request) {
  return withServerAdmin(async (user) => actionLimited(request) ?? startHostJob(request, user, { segments: ["updates", "all"], action: "server.update_all", target: null }));
}
