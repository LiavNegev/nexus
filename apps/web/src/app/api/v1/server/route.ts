import { NextResponse } from "next/server";
import { getServerOverview } from "@/lib/server-data";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async () => NextResponse.json(await getServerOverview()));
}
