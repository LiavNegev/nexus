import { getStoreOverview } from "@/lib/apps-api";
import { withUser } from "@/lib/session";
import { NextResponse } from "next/server";

/** The catalog with each app's state, recommendations, installs and current jobs. */
export function GET() {
  return withUser(async () => NextResponse.json(await getStoreOverview()));
}
