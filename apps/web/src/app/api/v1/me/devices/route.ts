import { getDb, schema } from "@panel/db";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";
import { withUser } from "@/lib/session";

const bodySchema = z.object({
  platform: z.literal("android"),
  pushToken: z.string().min(20).max(4096),
  appVersionCode: z.number().int().min(1).optional(),
}).strict();

/** One row per app session; a new token for the same session replaces the old one. */
export async function PUT(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, bodySchema);
    if (body instanceof Response) return body;
    // The device belongs to the session (not just the user), so signing out removes it.
    const session = await getAuth().api.getSession({ headers: await headers() });
    if (!session || session.user.id !== user.id) return jsonError("unauthorized", 401);
    const now = new Date();
    const [row] = await getDb()
      .insert(schema.mobileDevices)
      .values({ userId: user.id, sessionId: session.session.id, platform: body.platform, pushToken: body.pushToken, appVersionCode: body.appVersionCode ?? null, lastSeenAt: now })
      .onConflictDoUpdate({
        target: schema.mobileDevices.sessionId,
        set: { pushToken: body.pushToken, appVersionCode: body.appVersionCode ?? null, lastSeenAt: now },
      })
      .returning();
    return NextResponse.json({ id: row!.id, platform: row!.platform, appVersionCode: row!.appVersionCode, lastSeenAt: row!.lastSeenAt.toISOString() });
  });
}
