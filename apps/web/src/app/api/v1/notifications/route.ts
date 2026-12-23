import { countUnread, listNotifications } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => {
    const db = getDb();
    const [notifications, unread] = await Promise.all([listNotifications(db, user.id), countUnread(db, user.id)]);
    return NextResponse.json({ unread, notifications });
  });
}
