import { describe, expect, it } from "vitest";
import { arrivedOverHttps, buildCsp, clientKey, hasSessionCookie, isCsrfSafe, parsePanelOrigins, safeNextPath, securityHeaders } from "./security";

const allowedOrigins = ["https://nexus.tailnet.ts.net", "http://192.168.1.5:3080"];
const base = { method: "POST", origin: null, secFetchSite: null, cookie: "better-auth.session_token=abc", allowedOrigins };

describe("isCsrfSafe", () => {
  it("lets reads through", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect(isCsrfSafe({ ...base, method, origin: "https://evil.test" })).toBe(true);
  });
  it("refuses a cookie-carrying write from a foreign or missing origin", () => {
    expect(isCsrfSafe({ ...base, origin: "https://evil.test" })).toBe(false);
    expect(isCsrfSafe({ ...base, origin: "http://192.168.1.5:3081" })).toBe(false); // other port = other origin
    expect(isCsrfSafe({ ...base, origin: "null" })).toBe(false);
    expect(isCsrfSafe(base)).toBe(false);
    expect(isCsrfSafe({ ...base, secFetchSite: "same-site", origin: "http://192.168.1.5:3081" })).toBe(false);
    expect(isCsrfSafe({ ...base, secFetchSite: "cross-site" })).toBe(false);
  });
  it("accepts our own origins and same-origin fetches", () => {
    expect(isCsrfSafe({ ...base, origin: "https://nexus.tailnet.ts.net" })).toBe(true);
    expect(isCsrfSafe({ ...base, secFetchSite: "same-origin" })).toBe(true);
  });
  it("does not apply to requests without a session cookie (bearer, sign-in)", () => {
    expect(isCsrfSafe({ ...base, cookie: null, origin: "https://evil.test" })).toBe(true);
    expect(isCsrfSafe({ ...base, cookie: "theme=dark", origin: "https://evil.test" })).toBe(true);
  });
  it("recognises the HTTPS-prefixed cookie too", () => {
    expect(hasSessionCookie("a=1; __Secure-better-auth.session_token=x")).toBe(true);
    expect(hasSessionCookie("x-better-auth.session_token=x")).toBe(false);
  });
});

describe("security headers", () => {
  const headers = securityHeaders({ nonce: "NONCE123", https: false });
  it("builds a CSP with the nonce and the required directives", () => {
    const csp = headers["Content-Security-Policy"]!;
    expect(csp).toContain("script-src 'self' 'nonce-NONCE123' 'strict-dynamic'");
    for (const part of ["default-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'", "font-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"]) expect(csp).toContain(part);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
  it("adds the other headers, HSTS only over https", () => {
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Strict-Transport-Security"]).toBeUndefined();
    expect(securityHeaders({ nonce: "n", https: true })["Strict-Transport-Security"]).toContain("max-age=");
  });
  it("can widen form-action for the app link, and allows eval only in dev", () => {
    expect(buildCsp({ nonce: "n", formActionExtra: ["nexus:"] })).toContain("form-action 'self' nexus:");
    expect(buildCsp({ nonce: "n", dev: true })).toContain("'unsafe-eval'");
  });
  it("detects https from x-forwarded-proto", () => {
    expect(arrivedOverHttps(new Headers({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(arrivedOverHttps(new Headers({ "x-forwarded-proto": "http" }))).toBe(false);
    expect(arrivedOverHttps(new Headers())).toBe(false);
  });
});

describe("helpers", () => {
  it("parses panel origins", () => {
    expect(parsePanelOrigins({ BETTER_AUTH_URL: "https://a.test/path", PANEL_TRUSTED_ORIGINS: "http://b.test:3080, junk ,https://a.test" })).toEqual(["https://a.test", "http://b.test:3080"]);
  });
  it("keys rate limits by the TCP peer, never by a forwarded header", () => {
    expect(clientKey(new Headers({ "x-nexus-peer": "100.64.0.7", "x-forwarded-for": "10.0.0.1" }))).toBe("100.64.0.7");
    expect(clientKey(new Headers({ "x-forwarded-for": "100.64.0.7, 10.0.0.1" }))).toBe("unknown");
    expect(clientKey(new Headers())).toBe("unknown");
  });
  it("only accepts same-origin relative paths as next", () => {
    expect(safeNextPath("/oauth/mobile/authorize?a=b")).toBe("/oauth/mobile/authorize?a=b");
    for (const bad of ["//evil.test", "https://evil.test", "/\\evil.test", "evil", "", null, undefined, "/a\nb"]) expect(safeNextPath(bad)).toBeNull();
  });
});

describe("public https origin behind a tunnel (ADR-023)", () => {
  const env = { PANEL_URL: "https://nexus.example.com", PANEL_TRUSTED_ORIGINS: "http://192.0.2.10:3080, https://nexus.tailnet.ts.net/" };
  it("lists the public origin first and keeps LAN/Tailscale extras", () => {
    expect(parsePanelOrigins(env)).toEqual(["https://nexus.example.com", "http://192.0.2.10:3080", "https://nexus.tailnet.ts.net"]);
  });
  it("accepts cookie-carrying writes from every listed origin, not from others", () => {
    const allowed = parsePanelOrigins(env);
    for (const origin of allowed) expect(isCsrfSafe({ ...base, allowedOrigins: allowed, origin })).toBe(true);
    expect(isCsrfSafe({ ...base, allowedOrigins: allowed, origin: "http://nexus.example.com" })).toBe(false); // other scheme = other origin
    expect(isCsrfSafe({ ...base, allowedOrigins: allowed, origin: "https://evil.test" })).toBe(false);
  });
  it("sees a request that came through the tunnel as https (HSTS) via X-Forwarded-Proto", () => {
    expect(arrivedOverHttps(new Headers({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(arrivedOverHttps(new Headers())).toBe(false);
  });
});
