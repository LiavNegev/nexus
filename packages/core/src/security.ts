/**
 * Pure security helpers shared by the Next proxy (middleware) and the routes (ADR-014).
 * No `server-only` import and no Node-only APIs, so it also runs in the proxy.
 */

export const SESSION_COOKIE = "better-auth.session_token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The panel's own addresses from the environment (main address first, then trusted extras). */
export function parsePanelOrigins(env: Record<string, string | undefined>): string[] {
  const values = [env.BETTER_AUTH_URL || env.PANEL_URL || "", ...(env.PANEL_TRUSTED_ORIGINS ?? "").split(",")];
  const origins: string[] = [];
  for (const value of values) {
    try {
      if (value.trim()) origins.push(new URL(value.trim()).origin);
    } catch {
      // A malformed entry is skipped.
    }
  }
  return [...new Set(origins)];
}

/** True when the Cookie header carries a better-auth session cookie (with or without the HTTPS prefix). */
export function hasSessionCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((part) => {
    const name = part.trim().split("=")[0];
    return name === SESSION_COOKIE || name === `__Secure-${SESSION_COOKIE}`;
  });
}

export interface CsrfInput {
  method: string;
  origin: string | null;
  secFetchSite: string | null;
  cookie: string | null;
  allowedOrigins: string[];
}

/**
 * CSRF decision (audit A11). A browser attaches the session cookie to any request sent to the
 * panel, even one triggered by another web page on the same machine, so a state-changing
 * request that carries the cookie must prove it came from the panel itself: an `Origin` that
 * is one of our addresses, or `Sec-Fetch-Site: same-origin` (set by the browser, not forgeable
 * by page scripts). Requests without the cookie (e.g. Bearer tokens from the Android app)
 * have nothing for an attacker to ride on and pass.
 */
export function isCsrfSafe(input: CsrfInput): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;
  if (!hasSessionCookie(input.cookie)) return true;
  if (input.secFetchSite === "same-origin") return true;
  return input.origin !== null && input.allowedOrigins.includes(input.origin);
}

/** Per-request random value for the CSP; 16 random bytes, base64. */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface CspOptions {
  nonce: string;
  dev?: boolean;
  /** Extra targets a form may submit/redirect to, e.g. "nexus:" on the mobile consent page. */
  formActionExtra?: string[];
}

/**
 * Content-Security-Policy. Scripts only run with the request's nonce ('strict-dynamic' lets
 * those scripts load their own chunks). `style-src` keeps 'unsafe-inline' because React
 * server-renders inline `style=""` attributes (progress bars, calendar grid) and next-themes
 * injects a <style> at runtime; nonces cannot cover style attributes, and inline styles cannot
 * run code. No `upgrade-insecure-requests`: the panel is also served over plain HTTP on the LAN.
 */
export function buildCsp({ nonce, dev = false, formActionExtra = [] }: CspOptions): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "font-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    `form-action ${["'self'", ...formActionExtra].join(" ")}`,
    "object-src 'none'",
  ];
  return directives.join("; ");
}

export interface HeaderOptions extends CspOptions {
  https: boolean;
}

/** All security headers for one response. HSTS only over HTTPS: sending it over HTTP is ignored and misleading. */
export function securityHeaders(options: HeaderOptions): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Security-Policy": buildCsp(options),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Frame-Options": "DENY",
  };
  if (options.https) headers["Strict-Transport-Security"] = "max-age=31536000";
  return headers;
}

/** True when the request reached the proxy over HTTPS (Tailscale serve sets x-forwarded-proto). */
export function arrivedOverHttps(headers: Pick<Headers, "get">): boolean {
  return (headers.get("x-forwarded-proto") ?? "").split(",")[0]!.trim().toLowerCase() === "https";
}

/**
 * Key for per-client rate limits. First hop of X-Forwarded-For, like the audit log and
 * better-auth do. Limits: Next cannot see the TCP peer, so a client that talks to the web port
 * directly (not through Tailscale serve) can invent this header and dodge a limit; requests
 * with no usable header share one "unknown" bucket, which is the safe direction.
 */
export function clientKey(headers: Pick<Headers, "get">): string {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first && first.length <= 64 && /^[0-9a-fA-F:.]+$/.test(first) ? first : "unknown";
}

/** Only same-origin relative paths may be used as a post-login destination (no open redirect). */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || value.length > 2000 || !value.startsWith("/")) return null;
  if (value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return null;
  return value;
}
