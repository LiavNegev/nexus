import { NextResponse } from "next/server";
import { getServerOverview } from "@/lib/server-data";
import { withServerAdmin } from "@/lib/session";

export function GET() {
  return withServerAdmin(async () => NextResponse.json(await getServerOverview()));
}
