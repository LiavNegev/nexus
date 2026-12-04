import { canItem, visibleItems } from "@panel/core/authz";
import { getCalendarState, syncUser } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { calendarErrorResponse } from "@/lib/calendar-api";
import { withModule } from "@/lib/session";

/** Pulls changes from Google now instead of waiting for the background job. */
export function POST(request: Request) {
  return withModule(request, "calendar", "edit", async ({ access }) => {
    try {
      await syncUser(getDb(), access.ownerId);
    } catch (error) {
      return calendarErrorResponse(error);
    }
    return NextResponse.json(await getCalendarState(getDb(), access.ownerId, visibleItems(access), (id) => canItem(access, id, "edit"), access.access === "owner"));
  });
}
