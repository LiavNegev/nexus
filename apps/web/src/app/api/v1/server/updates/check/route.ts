import { actionLimited, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

/** Asks the registries, the package lists and the Nexus repository again. */
export function POST(request: Request) {
  return withServerAdmin(async (user) => actionLimited(request) ?? startHostJob(request, user, { segments: ["updates", "check"], action: "server.update_check", target: null }));
}
