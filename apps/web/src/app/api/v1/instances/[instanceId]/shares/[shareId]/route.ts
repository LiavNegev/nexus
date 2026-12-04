import { recordAudit } from "@panel/core/audit";
import { resolveAnyAccess } from "@panel/core/authz";
import { deleteShare, updateShare } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { notFoundResponse, readJson, requestIp } from "@/lib/http";
import { withUser } from "@/lib/session";

type Context = { params: Promise<{ instanceId: string; shareId: string }> };

const patchSchema = z.object({ permission: z.enum(["view", "edit"]) }).strict();

/** Owner only. */
export function PATCH(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const { instanceId, shareId } = await params;
    const db = getDb();
    const access = await resolveAnyAccess(db, user.id, instanceId, "owner");
    if (!access) return notFoundResponse();
    const body = await readJson(request, patchSchema);
    if (body instanceof Response) return body;
    const share = await updateShare(db, access.instanceId, shareId, body.permission);
    if (!share) return notFoundResponse();
    await recordAudit(db, {
      actorId: user.id,
      action: "share.update",
      target: `instance:${access.instanceId}`,
      meta: { module: access.module, itemKey: share.itemKey, grantee: share.grantee.id, permission: body.permission },
      ip: requestIp(request),
    });
    return NextResponse.json(share);
  });
}

/** The owner revokes, or the grantee leaves. Access ends with the next request. */
export function DELETE(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const { instanceId, shareId } = await params;
    const db = getDb();
    const removed = await deleteShare(db, user.id, instanceId, shareId);
    if (!removed) return notFoundResponse();
    await recordAudit(db, {
      actorId: user.id,
      action: "share.delete",
      target: `instance:${instanceId}`,
      meta: { module: removed.module, itemKey: removed.itemKey, grantee: removed.granteeId, permission: removed.permission, left: removed.granteeId === user.id },
      ip: requestIp(request),
    });
    return new NextResponse(null, { status: 204 });
  });
}
