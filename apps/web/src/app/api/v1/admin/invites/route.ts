import { recordAudit } from "@panel/core/audit";
import { createInvite, listInvites } from "@panel/core/invites";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { panelBaseUrl, readJson, requestIp } from "@/lib/http";
import { withAdmin } from "@/lib/session";

const createSchema = z
  .object({
    email: z.email().max(200).nullable().optional(),
    role: z.enum(["admin", "member"]).optional(),
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

export function GET() {
  return withAdmin(async () => NextResponse.json({ invites: await listInvites(getDb()) }));
}

/** The link contains the secret token: it is in this response only and never stored in clear. */
export function POST(request: Request) {
  return withAdmin(async (admin) => {
    const body = await readJson(request, createSchema);
    if (body instanceof Response) return body;
    const db = getDb();
    const { invite, token } = await createInvite(db, { createdBy: admin.id, email: body.email, role: body.role, expiresInDays: body.expiresInDays });
    await recordAudit(db, {
      actorId: admin.id,
      action: "invite.create",
      target: `invite:${invite.id}`,
      meta: { role: invite.role, restrictedToEmail: invite.email !== null, expiresAt: invite.expiresAt },
      ip: requestIp(request),
    });
    return NextResponse.json({ ...invite, url: `${panelBaseUrl(request)}/invite/${token}` }, { status: 201 });
  });
}
