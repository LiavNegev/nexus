import { getSharingOverview } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

/** The Shared area: what others shared with the caller, and what the caller shared. */
export function GET() {
  return withUser(async (user) => NextResponse.json(await getSharingOverview(getDb(), user.id)));
}
