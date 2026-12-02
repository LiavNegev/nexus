import { ACTION_NAMES, isOwnerOnlyAction } from "@panel/core/home-assistant/mapping";
import { runAction } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, haFailure, notFound } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

const bodySchema = z.strictObject({
  action: z.enum(ACTION_NAMES as [string, ...string[]]),
  value: z.union([z.number(), z.string().max(40), z.null()]).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ entityId: string }> }) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  // lock/unlock need the owner; everything else needs edit. Bad bodies are answered
  // inside withModule so signed-out and no-access callers still get 401/404 first.
  const need = parsed.success && isOwnerOnlyAction(parsed.data.action) ? "owner" : "edit";
  return withModule(request, "smartHome", need, async ({ access }) => {
    if (!parsed.success) return badRequest();
    const { entityId } = await params;
    try {
      const result = await runAction(getDb(), access.ownerId, access.access, decodeURIComponent(entityId), parsed.data.action, parsed.data.value);
      if (result.ok) return NextResponse.json(result.entity);
      if (result.error === "not_found" || result.error === "not_configured") return notFound(result.error);
      return badRequest(result.error);
    } catch (error) {
      return haFailure(error);
    }
  });
}
