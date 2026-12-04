import { canItem } from "@panel/core/authz";
import { deleteCalendarEvent, updateCalendarEvent } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { calendarErrorResponse, eventSchema } from "@/lib/calendar-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };
const invalid = () => NextResponse.json({ error: "invalid_request" }, { status: 400 });

export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "calendar", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    const body = eventSchema.safeParse(await request.json().catch(() => undefined));
    if (!id.success || !body.success) return invalid();
    try {
      await updateCalendarEvent(getDb(), access.ownerId, id.data, body.data, body.data.scope, (calendar) => canItem(access, calendar, "edit"));
    } catch (error) {
      return calendarErrorResponse(error);
    }
    return NextResponse.json({ ok: true });
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "calendar", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    const scope = z.enum(["this", "all"]).safeParse(new URL(request.url).searchParams.get("scope") ?? "this");
    if (!id.success || !scope.success) return invalid();
    try {
      await deleteCalendarEvent(getDb(), access.ownerId, id.data, scope.data, (calendar) => canItem(access, calendar, "edit"));
    } catch (error) {
      return calendarErrorResponse(error);
    }
    return NextResponse.json({ ok: true });
  });
}
