import { getDb } from "@panel/db";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

/** Unauthenticated liveness probe used by Docker. Exposes nothing but up/down. */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ status: "ok" });
  } catch {
    return NextResponse.json({ status: "db_unreachable" }, { status: 503 });
  }
}
