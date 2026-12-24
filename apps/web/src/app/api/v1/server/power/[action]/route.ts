import { z } from "zod";
import { freshAuthError } from "@/lib/apps-api";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { audit, notFoundResponse, readJson } from "@/lib/http";
import { actionLimited, startHostJob } from "@/lib/server-host";
import { withServerAdmin } from "@/lib/session";

const actionSchema = z.enum(["reboot", "shutdown"]);
const bodySchema = z.strictObject({ password: z.string().min(1).max(256) });

/** Reboot or shut down the server. Asks for the password again; refused attempts are audited too. */
export function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  return withServerAdmin(async (user) => {
    const action = actionSchema.safeParse((await params).action);
    if (!action.success) return notFoundResponse();
    const limited = actionLimited(request);
    if (limited) return limited;
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) {
      await audit(request, user.id, "server.power", action.data, { result: "invalid_body" });
      return body;
    }
    const auth = await requireFreshAuth(user.id, body.password);
    if (auth !== "ok") {
      await audit(request, user.id, "server.power", action.data, { result: auth === "locked" ? "too_many_attempts" : "wrong_password" });
      return freshAuthError(auth);
    }
    return startHostJob(request, user, { segments: ["power", action.data], action: "server.power", target: action.data });
  });
}
