import { modules } from "@panel/core/modules";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";

/** System modules (server, apps) are only listed for admins. */
export function GET() {
  return withUser(async (user) => NextResponse.json({ modules: modules.filter((m) => m.kind === "shareable" || user.role === "admin") }));
}
