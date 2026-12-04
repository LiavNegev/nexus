import { createMobileCode, mobileReturnPath, parseAuthorizeParams } from "@panel/core/mobile-auth";
import { isCsrfSafe, SESSION_COOKIE } from "@panel/core/security";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { panelOrigins } from "@/lib/public-origin";
import { getCurrentUser } from "@/lib/session";

const sendTo = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });

/**
 * The consent form posts here (a route handler rather than the page itself). It answers with a 303 to
 * our own /oauth/mobile/return page, not straight to nexus://auth: Chrome on Android does not
 * launch an app from a redirect that follows a form POST, but it does from a link the user taps. This is a state-changing, cookie-authenticated request outside /api, so it repeats
 * the proxy's origin check, and it re-validates every parameter instead of trusting the form.
 */
export async function POST(request: Request) {
  const csrfOk = isCsrfSafe({
    method: request.method,
    origin: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    // This handler is only useful with a session, so always apply the check (as if the cookie were present).
    cookie: SESSION_COOKIE,
    allowedOrigins: panelOrigins(),
  });
  if (!csrfOk) return NextResponse.json({ error: "csrf" }, { status: 403 });

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const params = parseAuthorizeParams(Object.fromEntries([...form.entries()].map(([key, value]) => [key, typeof value === "string" ? value : null])));
  if (!params) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  const user = await getCurrentUser();
  if (!user) return sendTo(`/login?next=${encodeURIComponent(`/oauth/mobile/authorize?${new URLSearchParams(params as unknown as Record<string, string>)}`)}`);

  if (form.get("decision") !== "allow") return sendTo(mobileReturnPath({ error: "access_denied", state: params.state }));

  const code = await createMobileCode(getDb(), { userId: user.id, codeChallenge: params.code_challenge });
  return sendTo(mobileReturnPath({ code, state: params.state }));
}
