import { actionLimited, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

/** apt update + upgrade; the host service stops if anything would be removed. */
export function POST(request: Request) {
  return withServerAdmin(async (user) => actionLimited(request) ?? startHostJob(request, user, { segments: ["updates", "debian"], action: "server.debian_upgrade", target: null }));
}
