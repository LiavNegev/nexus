import { getNotificationPrefs, saveNotificationPrefs } from "@panel/core/preferences-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { readJson } from "@/lib/http";
import { notificationPrefsSchema, notificationSettingsView } from "@/lib/preferences-api";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json(await notificationSettingsView(user, await getNotificationPrefs(getDb(), user.id))));
}

export function PUT(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, notificationPrefsSchema);
    if (body instanceof Response) return body;
    return NextResponse.json(await notificationSettingsView(user, await saveNotificationPrefs(getDb(), user.id, body)));
  });
}
