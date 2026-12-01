import { modules } from "@panel/core/modules";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async () => NextResponse.json({ modules }));
}
