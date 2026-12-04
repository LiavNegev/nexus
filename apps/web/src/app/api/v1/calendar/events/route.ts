import { canItem, visibleItems } from "@panel/core/authz";
import { createCalendarEvent, listEventsInRange } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { calendarErrorResponse, eventSchema } from "@/lib/calendar-api";
import { withModule } from "@/lib/session";

const rangeSchema = z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) });
const MAX_RANGE_MS = 100 * 24 * 60 * 60 * 1000;

export function GET(request: Request) {
  return withModule(request, "calendar", "view", async ({ access }) => {
    const range = rangeSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!range.success) return NextResponse.json({ error: "invalid_range" }, { status: 400 });
    const from = new Date(range.data.from);
    const to = new Date(range.data.to);
    if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_MS) return NextResponse.json({ error: "invalid_range" }, { status: 400 });
    return NextResponse.json({ events: await listEventsInRange(getDb(), access.ownerId, from, to, visibleItems(access)) });
  });
}

export function POST(request: Request) {
  return withModule(request, "calendar", "edit", async ({ access }) => {
    const body = eventSchema.safeParse(await request.json().catch(() => undefined));
    if (!body.success || !body.data.calendarId) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    try {
      await createCalendarEvent(getDb(), access.ownerId, body.data.calendarId, body.data, (id) => canItem(access, id, "edit"));
    } catch (error) {
      return calendarErrorResponse(error);
    }
    return NextResponse.json({ ok: true });
  });
}
