import { canItem, visibleItems } from "@panel/core/authz";
import { getCalendarState } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "calendar", "view", async ({ access }) => NextResponse.json(await getCalendarState(getDb(), access.ownerId, visibleItems(access), (id) => canItem(access, id, "edit"), access.access === "owner")));
}
