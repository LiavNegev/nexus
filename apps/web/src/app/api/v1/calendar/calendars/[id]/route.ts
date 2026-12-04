import { getCalendarState, setCalendarSelected, syncUser } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withModule } from "@/lib/session";

const bodySchema = z.object({ selected: z.boolean() });

/** Shows or hides one calendar in the panel: the owner's own setting, so owner only. */
export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withModule(request, "calendar", "owner", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    const body = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!id.success || !body.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    const db = getDb();
    if (!(await setCalendarSelected(db, access.ownerId, id.data, body.data.selected))) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    // A calendar that was just switched on needs its events fetched.
    if (body.data.selected) await syncUser(db, access.ownerId).catch(() => undefined);
    return NextResponse.json(await getCalendarState(db, access.ownerId));
  });
}
