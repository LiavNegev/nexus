import { listAudit } from "@panel/core/audit";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/http";
import { withAdmin } from "@/lib/session";

const querySchema = z.object({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function GET(request: Request) {
  return withAdmin(async () => {
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return jsonError("invalid_query", 400);
    return NextResponse.json({ entries: await listAudit(getDb(), query.data) });
  });
}
