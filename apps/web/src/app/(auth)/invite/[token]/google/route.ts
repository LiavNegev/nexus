import { checkInvite } from "@panel/core/invites";
import { createInviteMarker, googleLoginStatus, INVITE_COOKIE, INVITE_COOKIE_PATH, INVITE_MARKER_TTL_SECONDS } from "@panel/core/google-login";
import { getRegistrationMode } from "@panel/core/registration";
import { LIMITS } from "@panel/core/rate-limit";
import { arrivedOverHttps } from "@panel/core/security";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { jsonError, notFoundResponse, rateLimited } from "@/lib/http";

/**
 * "Accept with Google" on the invite page. The invite token must not travel through Google's
 * redirect (it would land in URLs and logs), so it is parked in a short-lived httpOnly cookie that
 * only the callback path receives (packages/core/src/google-login.ts); the user-create hook in
 * lib/auth.ts reads it there. Answers { url }: the page then navigates the browser to Google
 * (a plain form post would be blocked by the CSP form-action rule on the redirect).
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limited = rateLimited(request, "invite", LIMITS.invite);
  if (limited) return limited;
  if ((await getRegistrationMode(getDb())) === "closed") return jsonError("registration_closed", 403);
  const status = googleLoginStatus();
  if (!status.enabled) return notFoundResponse();
  const { token } = await params;
  if (token.length < 20 || token.length > 200 || !(await checkInvite(getDb(), token))) return notFoundResponse();
  // The state cookie better-auth sets must live on the address Google returns to.
  if (!arrivedOverHttps(request.headers)) return jsonError("https_required", 400);

  const started = await getAuth().api.signInSocial({
    body: { provider: "google", callbackURL: "/", newUserCallbackURL: "/", errorCallbackURL: "/login" },
    headers: request.headers,
    asResponse: true,
  });
  const body = (await started.json().catch(() => null)) as { url?: string } | null;
  if (!started.ok || !body?.url) return jsonError("google_unavailable", 502);

  const response = NextResponse.json({ url: body.url });
  for (const cookie of started.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  response.cookies.set(INVITE_COOKIE, createInviteMarker(token, process.env.BETTER_AUTH_SECRET ?? ""), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: INVITE_COOKIE_PATH,
    maxAge: INVITE_MARKER_TTL_SECONDS,
  });
  return response;
}
