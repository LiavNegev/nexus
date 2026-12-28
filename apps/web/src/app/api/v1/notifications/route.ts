import { countUnread, listNotifications } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => {
    const db = getDb();
    const [notifications, unread] = await Promise.all([listNotifications(db, user.id), countUnread(db, user.id)]);
    // `key` equals the one in /notifications/upcoming, so the phone shows each reminder once.
    return NextResponse.json({ unread, notifications: notifications.map((n) => ({ ...n, key: n.dedupeKey })) });
  });
}
