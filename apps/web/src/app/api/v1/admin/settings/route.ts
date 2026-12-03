import { getRegistrationMode, setRegistrationMode } from "@panel/core/registration";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, readJson } from "@/lib/http";
import { withAdmin } from "@/lib/session";

const updateSchema = z.object({ registration: z.object({ mode: z.enum(["open", "invite_only", "closed"]) }).strict() }).strict();

/** Admin only: withAdmin answers 404 to members, so they cannot even tell the endpoint exists. */
export function GET() {
  return withAdmin(async () => NextResponse.json({ registration: { mode: await getRegistrationMode(getDb()) } }));
}

/** Takes effect at once: every sign-up attempt reads the mode from the database. */
export function PATCH(request: Request) {
  return withAdmin(async (admin) => {
    const body = await readJson(request, updateSchema);
    if (body instanceof Response) return body;
    const { mode } = body.registration;
    const previous = await setRegistrationMode(getDb(), mode);
    if (previous !== mode) await audit(request, admin.id, "settings.registration", "registration.mode", { from: previous, to: mode });
    return NextResponse.json({ registration: { mode } });
  });
}
