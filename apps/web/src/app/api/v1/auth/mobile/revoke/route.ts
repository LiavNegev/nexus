import { recordAudit } from "@panel/core/audit";
import { getDb } from "@panel/db";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { requestIp } from "@/lib/http";
import { withUser } from "@/lib/session";

/** Signs the app out: deletes the session the bearer token belongs to. */
export function POST(request: Request) {
  return withUser(async (user) => {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: await headers() });
    if (session) {
      const { internalAdapter } = await auth.$context;
      await internalAdapter.deleteSession(session.session.token);
      await recordAudit(getDb(), { actorId: user.id, action: "auth.mobile_token_revoked", target: `user:${user.id}`, ip: requestIp(request) });
    }
    return new NextResponse(null, { status: 204 });
  });
}
