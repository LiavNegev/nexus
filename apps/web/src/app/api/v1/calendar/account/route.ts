import { disconnect, getCalendarState, saveOAuthClient } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { oauthClientSchema } from "@/lib/calendar-api";
import { audit } from "@/lib/http";
import { withModule } from "@/lib/session";

/** Saves the Google OAuth client (encrypted). The next step is /oauth/start. */
export function PUT(request: Request) {
  return withModule(request, "calendar", "owner", async ({ access, user }) => {
    const body = oauthClientSchema.safeParse(await request.json().catch(() => undefined));
    if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await saveOAuthClient(getDb(), access.ownerId, body.data);
    await audit(request, user.id, "calendar.account_save", `calendar:${access.instanceId}`);
    return NextResponse.json(await getCalendarState(getDb(), access.ownerId));
  });
}

/** Disconnects from Google and removes the local copy of calendars and events. */
export function DELETE(request: Request) {
  return withModule(request, "calendar", "owner", async ({ access, user }) => {
    await disconnect(getDb(), access.ownerId);
    await audit(request, user.id, "calendar.account_disconnect", `calendar:${access.instanceId}`);
    return NextResponse.json(await getCalendarState(getDb(), access.ownerId));
  });
}
