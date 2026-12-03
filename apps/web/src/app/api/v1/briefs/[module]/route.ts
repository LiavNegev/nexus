import { BRIEF_MODULES, getBrief } from "@panel/core/briefs";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/session";

type Params = { params: Promise<{ module: string }> };

const query = z.object({ module: z.enum(BRIEF_MODULES), instance: z.string().max(64).nullable() });

/**
 * One module's brief (contract: getBrief). No access, an unknown module and a module without a
 * brief are all the same 404, so nothing about other people's instances leaks.
 */
export function GET(request: Request, { params }: Params) {
  return withUser(async (user) => {
    const parsed = query.safeParse({ module: (await params).module, instance: new URL(request.url).searchParams.get("instance") });
    if (!parsed.success) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const brief = await getBrief(getDb(), user, parsed.data.module, parsed.data.instance || null);
    return brief ? NextResponse.json(brief) : NextResponse.json({ error: "not_found" }, { status: 404 });
  });
}
