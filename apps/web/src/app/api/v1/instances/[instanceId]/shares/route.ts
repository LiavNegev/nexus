import { recordAudit } from "@panel/core/audit";
import { resolveAnyAccess } from "@panel/core/authz";
import { createShare, listShares } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, notFoundResponse, readJson, requestIp } from "@/lib/http";
import { withUser } from "@/lib/session";

type Context = { params: Promise<{ instanceId: string }> };

const createSchema = z.object({ granteeId: z.string().min(1).max(100), permission: z.enum(["view", "edit"]) }).strict();

/** Owner only. */
export function GET(_request: Request, { params }: Context) {
  return withUser(async (user) => {
    const db = getDb();
    const access = await resolveAnyAccess(db, user.id, (await params).instanceId, "owner");
    if (!access) return notFoundResponse();
    return NextResponse.json({ shares: await listShares(db, access.instanceId) });
  });
}

/** Owner only. Sharing again with the same user replaces the permission. */
export function POST(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const db = getDb();
    const access = await resolveAnyAccess(db, user.id, (await params).instanceId, "owner");
    if (!access) return notFoundResponse();
    const body = await readJson(request, createSchema);
    if (body instanceof Response) return body;
    const result = await createShare(db, { instanceId: access.instanceId, ownerId: user.id, granteeId: body.granteeId, permission: body.permission });
    if (!result.ok) return jsonError(result.error === "self" ? "cannot_share_with_self" : "unknown_user", 400);
    await recordAudit(db, {
      actorId: user.id,
      action: result.replaced ? "share.update" : "share.create",
      target: `instance:${access.instanceId}`,
      meta: { module: access.module, grantee: body.granteeId, permission: body.permission },
      ip: requestIp(request),
    });
    return NextResponse.json(result.share, { status: 201 });
  });
}
