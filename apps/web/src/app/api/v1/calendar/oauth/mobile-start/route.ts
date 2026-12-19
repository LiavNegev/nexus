import { createOAuthHandoff } from "@panel/core/calendar-handoff";
import { ensureOAuthClient } from "@panel/core/calendar-store";
import { LIMITS } from "@panel/core/rate-limit";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { audit, rateLimited } from "@/lib/http";
import { withModule } from "@/lib/session";

/**
 * The Android app links Google in a Chrome Custom Tab, which has no session cookie. The app calls
 * this with its bearer token and opens the returned one-time URL (ADR-025). Same owner-only rule
 * and `?instance=` as the web start route; Calendar and Tasks share this one link (one Google connection).
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "calendar-oauth-handoff", LIMITS.mobileOauthHandoff);
  if (limited) return limited;
  return withModule(request, "calendar", "owner", async ({ user, access }) => {
    const db = getDb();
    const client = await ensureOAuthClient(db, access.ownerId);
    if (!client) return NextResponse.json({ error: "no_client" }, { status: 409 });
    const token = await createOAuthHandoff(db, { userId: user.id, ownerId: access.ownerId });
    // Google sends the browser back to the redirect address, and the state cookie only travels to the
    // host that set it, so the whole flow must start on that same address (as the web page does).
    const origin = new URL(client.redirectUri).origin;
    await audit(request, user.id, "calendar.mobile_oauth_handoff", `user:${user.id}`);
    return NextResponse.json({ url: `${origin}/api/v1/calendar/oauth/start?handoff=${token}` }, { headers: { "Cache-Control": "no-store" } });
  });
}
