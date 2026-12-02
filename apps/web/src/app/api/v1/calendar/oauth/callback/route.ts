import { completeAuthorization, getOAuthClient, syncUser } from "@panel/core/calendar-store";
import { getDb } from "@panel/db";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { OAUTH_STATE_COOKIE } from "@/lib/calendar-api";
import { audit } from "@/lib/http";
import { publicOrigin } from "@/lib/public-origin";
import { getCurrentUser } from "@/lib/session";

/** Google redirects here after the consent screen. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  const params = new URL(request.url).searchParams;
  const db = getDb();
  const client = user ? await getOAuthClient(db, user.id) : null;

  // Redirect within the address the user is actually on: the server sits behind a proxy and
  // request.url says 0.0.0.0, so it is never used for a redirect.
  const origin = client ? new URL(client.redirectUri).origin : publicOrigin(request);
  const back = (result: string) => {
    const response = NextResponse.redirect(`${origin}/calendar?${result}`);
    response.cookies.delete({ name: OAUTH_STATE_COOKIE, path: "/api/v1/calendar/oauth" });
    return response;
  };

  if (!user) return NextResponse.redirect(`${origin}/login`);
  if (!client) return back("error=no_client");
  if (params.get("error")) return back("error=denied");

  const expected = (await cookies()).get(OAUTH_STATE_COOKIE)?.value;
  const code = params.get("code");
  if (!code || !expected || params.get("state") !== expected) return back("error=state");

  try {
    await completeAuthorization(db, user.id, code);
    await audit(request, user.id, "calendar.oauth_connect", `user:${user.id}`);
  } catch (error) {
    console.error("[calendar] authorization failed:", error instanceof Error ? error.message : error);
    return back("error=exchange");
  }

  // First import runs in the background; the calendar page shows progress.
  void syncUser(db, user.id, { full: true }).catch((error: unknown) => {
    console.error("[calendar] first sync failed:", error instanceof Error ? error.message : error);
  });
  return back("connected=1");
}
