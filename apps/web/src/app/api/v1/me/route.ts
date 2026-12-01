import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json({ user }));
}
