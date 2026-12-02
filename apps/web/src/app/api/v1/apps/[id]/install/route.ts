import { getApp } from "@panel/core/apps/catalog";
import { isValidHostPort, validateFields } from "@panel/core/apps/fields";
import { queueInstall } from "@panel/core/apps/store";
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
  fields: z.record(z.string(), z.unknown()).default({}),
  webPort: z.number().nullable().optional(),
});

/** Queues the install of a catalog app. Needs the account password. Answers 202 with the job id. */
export function POST(request: Request, { params }: Context) {
  return withAdmin(async (user) => {
    const app = getApp((await params).id);
    if (!app) return appsError("unknown_app", 404);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return appsError("invalid_body");

    const auth = await requireFreshAuth(user.id, parsed.data.password);
    if (auth !== "ok") return freshAuthError(auth);

    const check = validateFields(app, parsed.data.fields);
    if (!check.ok) return NextResponse.json({ error: "invalid_fields", fields: check.errors }, { status: 400 });
    const webPort = parsed.data.webPort ?? undefined;
    if (webPort !== undefined && !isValidHostPort(webPort)) return appsError("invalid_port");
    const fixedWeb = app.ports.find((port) => port.name === "web")?.fixed;
    if (fixedWeb && webPort !== undefined) return appsError("invalid_port");

    let result: Awaited<ReturnType<typeof queueInstall>>;
    try {
      result = await queueInstall(getDb(), user.id, app.id, { fields: check.fields, passwords: check.passwords, webPort });
    } catch {
      // A database error message carries the query's parameters, passwords included: log nothing of it.
      console.error(`[apps] could not queue the install of ${app.id}`);
      return appsError("internal_error", 500);
    }
    if (!result.ok) return appsError(result.error, 409);
    await audit(request, user.id, "app.install", `app:${app.id}`);
    return NextResponse.json({ jobId: result.jobId }, { status: 202 });
  });
}
