import { requestSync } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFinanceState } from "@/lib/finance-api";
import { withUser } from "@/lib/session";

/** Queues a sync; the background service picks it up within seconds. */
export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    if (!(await requestSync(getDb(), user.id, id.data))) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(await getFinanceState(user.id));
  });
}
