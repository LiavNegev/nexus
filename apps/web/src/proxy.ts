import { NextResponse, type NextRequest } from "next/server";
import { getLimiter, LIMITS } from "@panel/core/rate-limit";
import { arrivedOverHttps, clientKey, generateNonce, isCsrfSafe, parsePanelOrigins, securityHeaders } from "@panel/core/security";

/**
 * Runs in front of every request (ADR-014; Next 16 calls "middleware" a "proxy"):
 *  1. CSRF check for state-changing /api requests that carry a session cookie (audit A11).
 *  2. A generous per-address rate limit for /api/v1 (audit A14).
 *  3. Security headers, including a CSP with a fresh nonce for every page (audit A12).
 * The logic lives in @panel/core/security and @panel/core/rate-limit so it can be unit-tested.
 */

const dev = process.env.NODE_ENV === "development";

/** The return page carries the one-time code in its URL, so it must never be cached or leak through Referer. */
const MOBILE_RETURN_PATH = "/oauth/mobile/return";

function jsonResponse(body: unknown, status: number, headers: Record<string, string>, extra: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...headers, ...extra } });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = generateNonce();
  const headers = securityHeaders({
    nonce,
    dev,
    https: arrivedOverHttps(request.headers),
  });
  if (pathname === MOBILE_RETURN_PATH) {
    headers["Cache-Control"] = "no-store";
    headers["Referrer-Policy"] = "no-referrer";
  }

  if (pathname.startsWith("/api/")) {
    const safe = isCsrfSafe({
      method: request.method,
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
      cookie: request.headers.get("cookie"),
      allowedOrigins: parsePanelOrigins(process.env),
    });
    if (!safe) return jsonResponse({ error: "csrf" }, 403, headers);

    if (pathname.startsWith("/api/v1/")) {
      const result = getLimiter("api", LIMITS.api).hit(clientKey(request.headers));
      if (!result.allowed) return jsonResponse({ error: "rate_limited" }, 429, headers, { "Retry-After": String(result.retryAfterSec) });
    }
  }

  // Next reads the nonce from the request's CSP header and stamps it on its own scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", headers["Content-Security-Policy"]!);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export const config = {
  // Everything except Next's build output and the favicon, which are static and nonce-free.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
