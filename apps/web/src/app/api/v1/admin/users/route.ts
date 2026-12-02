import { listUsers } from "@panel/core/users";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/session";

export function GET() {
  return withAdmin(async () => NextResponse.json({ users: await listUsers(getDb()) }));
}
