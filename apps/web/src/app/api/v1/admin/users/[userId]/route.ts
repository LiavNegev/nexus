import { recordAudit } from "@panel/core/audit";
import { deleteUser, setRole } from "@panel/core/users";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { jsonError, notFoundResponse, readJson, requestIp } from "@/lib/http";
import { withAdmin } from "@/lib/session";

type Context = { params: Promise<{ userId: string }> };

const roleSchema = z.object({ role: z.enum(["admin", "member"]) }).strict();
const deleteSchema = z.object({ password: z.string().min(1).max(256) }).strict();

export function PATCH(request: Request, { params }: Context) {
  return withAdmin(async (admin) => {
    const { userId } = await params;
    const body = await readJson(request, roleSchema);
    if (body instanceof Response) return body;
    const db = getDb();
    const result = await setRole(db, userId, body.role);
    if (!result.ok) return result.error === "not_found" ? notFoundResponse() : jsonError(result.error, 400);
    if (result.previous !== body.role) {
      await recordAudit(db, { actorId: admin.id, action: "user.role_change", target: `user:${userId}`, meta: { from: result.previous, to: body.role }, ip: requestIp(request) });
    }
    return NextResponse.json(result.user);
  });
}

/** Deletes the user and, through foreign keys, everything they own. Needs the admin's password. */
export function DELETE(request: Request, { params }: Context) {
  return withAdmin(async (admin) => {
    const { userId } = await params;
    const body = await readJson(request, deleteSchema);
    if (body instanceof Response) return body;
    const auth = await requireFreshAuth(admin.id, body.password);
    if (auth === "locked") return jsonError("locked", 403);
    if (auth !== "ok") return jsonError("wrong_password", 403);
    const db = getDb();
    const result = await deleteUser(db, admin.id, userId);
    if (!result.ok) return result.error === "not_found" ? notFoundResponse() : jsonError(result.error === "self" ? "cannot_delete_self" : "last_admin", 400);
    await recordAudit(db, { actorId: admin.id, action: "user.delete", target: `user:${userId}`, meta: { email: result.deleted.email, role: result.deleted.role }, ip: requestIp(request) });
    return new NextResponse(null, { status: 204 });
  });
}
