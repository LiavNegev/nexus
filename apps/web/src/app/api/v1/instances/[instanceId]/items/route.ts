import { isShareableModule, resolveAnyAccess } from "@panel/core/authz";
import { listShareItems } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse } from "@/lib/http";
import { withUser } from "@/lib/session";

/**
 * Owner only: what can be shared one by one (calendars, task lists). Empty for shopping and the
 * smart home, which are shared whole. 404 for a module that is not shareable.
 */
export function GET(_request: Request, { params }: { params: Promise<{ instanceId: string }> }) {
  return withUser(async (user) => {
    const db = getDb();
    const access = await resolveAnyAccess(db, user.id, (await params).instanceId, "owner");
    if (!access || !isShareableModule(access.module)) return notFoundResponse();
    return NextResponse.json({ items: await listShareItems(db, access.ownerId, access.module) });
  });
}
