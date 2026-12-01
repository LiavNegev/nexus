import { getCalendarState, syncUser } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { calendarErrorResponse } from "@/lib/calendar-api";
import { withUser } from "@/lib/session";

/** Pulls changes from Google now instead of waiting for the background job. */
export function POST() {
  return withUser(async (user) => {
    try {
      await syncUser(getDb(), user.id);
    } catch (error) {
      return calendarErrorResponse(error);
    }
    return NextResponse.json(await getCalendarState(getDb(), user.id));
  });
}
