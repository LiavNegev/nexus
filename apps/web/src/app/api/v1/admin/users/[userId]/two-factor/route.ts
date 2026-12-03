import { recordAudit } from "@panel/core/audit";
import { resetTwoFactor } from "@panel/core/users";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { jsonError, notFoundResponse, readJson, requestIp } from "@/lib/http";
import { withAdmin } from "@/lib/session";

type Context = { params: Promise<{ userId: string }> };

const bodySchema = z.object({ password: z.string().min(1).max(256) }).strict();

/**
 * Turns off someone's two-step sign-in, for when they lost their authenticator and their backup
 * codes (ADR-018). Needs the admin's password; signs the user out everywhere; audited.
 */
export function DELETE(request: Request, { params }: Context) {
  return withAdmin(async (admin) => {
    const { userId } = await params;
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;
    const auth = await requireFreshAuth(admin.id, body.password);
    if (auth === "locked") return jsonError("locked", 403);
    if (auth !== "ok") return jsonError("wrong_password", 403);
    const db = getDb();
    const result = await resetTwoFactor(db, userId);
    if (!result.ok) return notFoundResponse();
    await recordAudit(db, { actorId: admin.id, action: "user.two_factor_reset", target: `user:${userId}`, meta: { wasEnabled: result.wasEnabled }, ip: requestIp(request) });
    return new NextResponse(null, { status: 204 });
  });
}
