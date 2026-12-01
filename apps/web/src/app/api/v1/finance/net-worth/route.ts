import { netWorthSeries } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

/** Net worth per day since the first known balance. Kept out of the polled finance state: it only changes on a sync. */
export function GET() {
  return withUser(async (user) => NextResponse.json({ points: await netWorthSeries(getDb(), user.id) }));
}
