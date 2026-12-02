import { recordAudit } from "@panel/core/audit";
import { revokeInvite } from "@panel/core/invites";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse, requestIp } from "@/lib/http";
import { withAdmin } from "@/lib/session";

export function DELETE(request: Request, { params }: { params: Promise<{ inviteId: string }> }) {
  return withAdmin(async (admin) => {
    const { inviteId } = await params;
    const db = getDb();
    if (!(await revokeInvite(db, inviteId))) return notFoundResponse();
    await recordAudit(db, { actorId: admin.id, action: "invite.revoke", target: `invite:${inviteId}`, ip: requestIp(request) });
    return new NextResponse(null, { status: 204 });
  });
}
