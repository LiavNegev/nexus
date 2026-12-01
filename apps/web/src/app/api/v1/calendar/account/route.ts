import { disconnect, getCalendarState, saveOAuthClient } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { oauthClientSchema } from "@/lib/calendar-api";
import { withUser } from "@/lib/session";

/** Saves the Google OAuth client (encrypted). The next step is /oauth/start. */
export function PUT(request: Request) {
  return withUser(async (user) => {
    const body = oauthClientSchema.safeParse(await request.json().catch(() => undefined));
    if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await saveOAuthClient(getDb(), user.id, body.data);
    return NextResponse.json(await getCalendarState(getDb(), user.id));
  });
}

/** Disconnects from Google and removes the local copy of calendars and events. */
export function DELETE() {
  return withUser(async (user) => {
    await disconnect(getDb(), user.id);
    return NextResponse.json(await getCalendarState(getDb(), user.id));
  });
}
