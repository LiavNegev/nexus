import { listDirectory } from "@panel/core/sharing";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

/** Other users, id + name + e-mail only: what the share dialog needs to pick someone. */
export function GET() {
  return withUser(async (user) => NextResponse.json({ users: await listDirectory(getDb(), user.id) }));
}
