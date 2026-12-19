import { randomBytes } from "node:crypto";
import { bindOAuthState, consumeOAuthHandoff } from "@panel/core/calendar-handoff";
import { ensureOAuthClient } from "@panel/core/calendar-store";
import { buildAuthUrl } from "@panel/core/google-calendar";
import { LIMITS } from "@panel/core/rate-limit";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { OAUTH_STATE_COOKIE } from "@/lib/calendar-api";
import { rateLimited } from "@/lib/http";
import { withModule } from "@/lib/session";

/** Sends the browser to Google's consent screen. */
export async function GET(request: Request) {
  const handoff = new URL(request.url).searchParams.get("handoff");
  if (handoff) {
    // The Android app's Custom Tab has no cookie: a one-time link made by POST /calendar/oauth/mobile-start
    // (an owner-checked bearer call) stands in for the session, and only for this one request.
    const limited = rateLimited(request, "calendar-oauth-handoff-start", LIMITS.mobileOauthHandoff);
    if (limited) return limited;
    const grant = await consumeOAuthHandoff(getDb(), handoff);
    if (!grant) return NextResponse.json({ error: "invalid_handoff" }, { status: 400 });
    return begin(grant.ownerId, grant.userId, true);
  }
  return withModule(request, "calendar", "owner", ({ user, access }) => begin(access.ownerId, user.id, false));
}

async function begin(ownerId: string, userId: string, handoff: boolean): Promise<Response> {
  const db = getDb();
  const client = await ensureOAuthClient(db, ownerId);
  if (!client) return NextResponse.json({ error: "no_client" }, { status: 409 });

  // The state value ties Google's answer to this browser, so a forged callback is rejected.
  const state = randomBytes(24).toString("hex");
  // Without a session the callback learns the person from the state itself (stored server-side).
  if (handoff) await bindOAuthState(db, state, userId);
  const response = NextResponse.redirect(buildAuthUrl(client, state));
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: client.redirectUri.startsWith("https:"),
    maxAge: 600,
    path: "/api/v1/calendar/oauth",
  });
  return response;
}
