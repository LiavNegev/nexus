import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json(await getCalendarState(getDb(), user.id)));
}
