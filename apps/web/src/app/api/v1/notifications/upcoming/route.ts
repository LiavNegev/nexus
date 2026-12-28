import { upcomingReminders } from "@panel/core/reminders-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => {
    const now = new Date();
    const { enabled, items } = await upcomingReminders(getDb(), user.id, { now });
    return NextResponse.json({ pushEnabled: enabled, now, items: items.map(({ key, at, kind, params, link, meal, day }) => ({ key, at, kind, params, link, meal, day })) });
  });
}
