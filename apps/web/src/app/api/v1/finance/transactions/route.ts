import { listTransactions } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withModule } from "@/lib/session";

const querySchema = z.object({
  accountId: z.uuid().optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export function GET(request: Request) {
  return withModule(request, "finance", "view", async ({ access }) => {
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
    const { accountId, search, limit, offset } = query.data;
    return NextResponse.json(await listTransactions(getDb(), access.ownerId, { accountId, search: search || undefined, limit, offset }));
  });
}
