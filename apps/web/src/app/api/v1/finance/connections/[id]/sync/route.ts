import { requestSync } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFinanceState } from "@/lib/finance-api";
import { withModule } from "@/lib/session";

/** Queues a sync; the background service picks it up within seconds. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withModule(request, "finance", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    if (!(await requestSync(getDb(), access.ownerId, id.data))) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(await getFinanceState(access.ownerId));
  });
}
