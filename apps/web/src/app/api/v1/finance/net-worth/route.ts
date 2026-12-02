import { netWorthSeries } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withModule } from "@/lib/session";

/** Net worth per day since the first known balance. Kept out of the polled finance state: it only changes on a sync. */
export function GET(request: Request) {
  return withModule(request, "finance", "view", async ({ access }) => NextResponse.json({ points: await netWorthSeries(getDb(), access.ownerId) }));
}
