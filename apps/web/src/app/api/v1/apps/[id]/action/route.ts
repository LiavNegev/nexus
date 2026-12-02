import { getApp } from "@panel/core/apps/catalog";
import { queueAction } from "@panel/core/apps/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { appsError } from "@/lib/apps-api";
import { audit } from "@/lib/http";
import { withAdmin } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const body = z.object({ action: z.enum(["start", "stop", "restart", "update"]) });

/**
 * Start, stop, restart or update an installed app. No password: none of these
 * removes anything, and start/stop/restart are already open on the server page.
 */
export function POST(request: Request, { params }: Context) {
  return withAdmin(async (user) => {
    const app = getApp((await params).id);
    if (!app) return appsError("unknown_app", 404);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return appsError("invalid_body");
    const result = await queueAction(getDb(), user.id, app.id, parsed.data.action);
    if (!result.ok) return appsError(result.error, 409);
    await audit(request, user.id, "app.action", `app:${app.id}`, { action: parsed.data.action });
    return NextResponse.json({ jobId: result.jobId }, { status: 202 });
  });
}
