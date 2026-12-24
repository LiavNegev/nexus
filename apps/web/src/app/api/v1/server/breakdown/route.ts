import { NextResponse } from "next/server";
import { z } from "zod";
import { getBreakdown } from "@/lib/server-data";
import { withServerAdmin } from "@/lib/session";

const querySchema = z.object({
  range: z.enum(["1h", "24h", "7d"]),
  // Start of a chart bucket, epoch milliseconds, within the last 31 days (checked per request).
  from: z.coerce
    .number()
    .int()
    .refine((value) => value >= Date.now() - 31 * 86_400_000 && value <= Date.now() + 60_000, "out_of_range"),
});

/** Which containers used the CPU and memory at one point of the history charts. */
export function GET(request: Request) {
  return withServerAdmin(async () => {
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
    return NextResponse.json(await getBreakdown(query.data.range, query.data.from));
  });
}
