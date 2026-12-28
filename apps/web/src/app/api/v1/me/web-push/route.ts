import { removeSubscription, saveSubscription } from "@panel/core/web-push";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { subscriptionSchema } from "@/lib/preferences-api";
import { getSessionId, withUser } from "@/lib/session";

/** This browser wants pushes. Tied to the session, so signing out ends it. */
export function PUT(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, subscriptionSchema);
    if (body instanceof Response) return body;
    const sessionId = await getSessionId();
    if (!sessionId) return jsonError("unauthorized", 401);
    await saveSubscription(getDb(), { userId: user.id, sessionId }, body);
    return NextResponse.json({ ok: true });
  });
}

/** Someone else's or an unknown address answers the same: nothing to tell apart. */
export function DELETE(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, z.object({ endpoint: z.string().max(2000) }));
    if (body instanceof Response) return body;
    await removeSubscription(getDb(), user.id, body.endpoint);
    return NextResponse.json({ ok: true });
  });
}
