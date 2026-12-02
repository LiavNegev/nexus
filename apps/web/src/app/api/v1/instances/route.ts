import { listInstances } from "@panel/core/authz";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json(await listInstances(getDb(), user.id)));
}
