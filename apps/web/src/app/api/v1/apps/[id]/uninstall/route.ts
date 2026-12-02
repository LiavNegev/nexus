import { getApp } from "@panel/core/apps/catalog";
import { queueAction } from "@panel/core/apps/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { appsError, freshAuthError } from "@/lib/apps-api";
import { audit } from "@/lib/http";
import { requireFreshAuth } from "@/lib/fresh-auth";
import { withAdmin } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const body = z.object({
  password: z.string().max(256),
  deleteData: z.boolean(),
  /** Deleting data also needs the app's name typed out. */
  confirmName: z.string().max(100).optional(),
});

/** Removes an installed app; its data is kept unless deleteData (with the name typed). Needs the password. */
export function POST(request: Request, { params }: Context) {
  return withAdmin(async (user) => {
    const app = getApp((await params).id);
    if (!app) return appsError("unknown_app", 404);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return appsError("invalid_body");

    const auth = await requireFreshAuth(user.id, parsed.data.password);
    if (auth !== "ok") return freshAuthError(auth);

    if (parsed.data.deleteData && parsed.data.confirmName?.trim().toLowerCase() !== app.name.toLowerCase()) {
      return appsError("name_mismatch");
    }
    const result = await queueAction(getDb(), user.id, app.id, "uninstall", { deleteData: parsed.data.deleteData });
    if (!result.ok) return appsError(result.error, 409);
    await audit(request, user.id, "app.uninstall", `app:${app.id}`, { deleteData: parsed.data.deleteData });
    return NextResponse.json({ jobId: result.jobId }, { status: 202 });
  });
}
