import { markAllRead } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function POST() {
  return withUser(async (user) => {
    await markAllRead(getDb(), user.id);
    return NextResponse.json({ ok: true });
  });
}
