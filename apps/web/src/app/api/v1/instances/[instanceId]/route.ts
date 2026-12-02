import { recordAudit } from "@panel/core/audit";
import { resolveAnyAccess } from "@panel/core/authz";
import { renameInstance } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { notFoundResponse, readJson, requestIp } from "@/lib/http";
import { withUser } from "@/lib/session";

const bodySchema = z.object({ name: z.string().max(80).nullable() }).strict();

/** Owner only. */
export function PATCH(request: Request, { params }: { params: Promise<{ instanceId: string }> }) {
  return withUser(async (user) => {
    const { instanceId } = await params;
    const db = getDb();
    const access = await resolveAnyAccess(db, user.id, instanceId, "owner");
    if (!access) return notFoundResponse();
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;
    const updated = await renameInstance(db, user.id, access.instanceId, body.name);
    if (!updated) return notFoundResponse();
    await recordAudit(db, { actorId: user.id, action: "instance.rename", target: `instance:${access.instanceId}`, meta: { module: access.module }, ip: requestIp(request) });
    return NextResponse.json(updated);
  });
}
