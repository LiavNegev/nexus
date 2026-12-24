import { NextResponse } from "next/server";
import { z } from "zod";
import { getHistory } from "@/lib/server-data";
import { withServerAdmin } from "@/lib/session";

const querySchema = z.object({
  range: z.enum(["1h", "24h", "7d"]).default("24h"),
  container: z.string().min(1).max(200).optional(),
});

export function GET(request: Request) {
  return withServerAdmin(async () => {
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
    const points = await getHistory(query.data.range, query.data.container);
    return NextResponse.json({ range: query.data.range, points });
  });
}
