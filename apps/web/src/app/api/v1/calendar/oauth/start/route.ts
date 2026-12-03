import { randomBytes } from "node:crypto";
import { ensureOAuthClient } from "@panel/core/calendar-store";
import { buildAuthUrl } from "@panel/core/google-calendar";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { OAUTH_STATE_COOKIE } from "@/lib/calendar-api";
import { withModule } from "@/lib/session";

/** Sends the browser to Google's consent screen. */
export function GET(request: Request) {
  return withModule(request, "calendar", "owner", async ({ access }) => {
    const client = await ensureOAuthClient(getDb(), access.ownerId);
    if (!client) return NextResponse.json({ error: "no_client" }, { status: 409 });

    // The state value ties Google's answer to this browser, so a forged callback is rejected.
    const state = randomBytes(24).toString("hex");
    const response = NextResponse.redirect(buildAuthUrl(client, state));
    response.cookies.set(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: client.redirectUri.startsWith("https:"),
      maxAge: 600,
      path: "/api/v1/calendar/oauth",
    });
    return response;
  });
}
