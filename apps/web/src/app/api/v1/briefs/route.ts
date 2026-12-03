import { listBriefTiles } from "@panel/core/briefs";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

/** The home page tiles for the caller (contract: listBriefs). Each card then loads its own brief. */
export function GET() {
  return withUser(async (user) => NextResponse.json({ briefs: await listBriefTiles(getDb(), user) }));
}
