import { NextResponse } from "next/server";
import { getServerOverview } from "@/lib/server-data";
import { withAdmin } from "@/lib/session";

export function GET() {
  return withAdmin(async () => NextResponse.json(await getServerOverview()));
}
