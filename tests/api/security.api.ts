import { randomBytes, randomUUID } from "node:crypto";
import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, Client, PASSWORD, connect, randomIp, seedUser, signIn } from "./helpers";

/** CSRF, security headers, cookie attributes, rate limits and audit lines, over real HTTP. */
const db = connect();
let user: { id: string; email: string };
let cookieClient: Client;

beforeAll(async () => {
  user = await seedUser(db.db, "SecUser");
  cookieClient = await signIn(user.email);
});

afterAll(async () => {
  await db.pool.end();
});

/** A plain fetch with full control over headers (no automatic Origin). */
const raw = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  fetch(`${BASE_URL}${path}`, { redirect: "manual", ...init, headers: { "x-forwarded-for": randomIp(), ...init.headers } });

describe("CSRF (A11)", () => {
  it("refuses a cookie-carrying write from another origin", async () => {
    const reply = await cookieClient.request("PATCH", "/api/v1/me", { theme: "dark" }, { Origin: "https://evil.example" });
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({ error: "csrf" });
  });

  it("refuses a cookie-carrying write with no Origin at all", async () => {
    const response = await raw("/api/v1/me", { method: "PATCH", headers: { Cookie: cookieClient.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ theme: "dark" }) });
    expect(response.status).toBe(403);
  });

  it("also guards better-auth's own endpoints", async () => {
    const response = await raw("/api/auth/sign-out", { method: "POST", headers: { Cookie: cookieClient.cookie, Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
    expect(response.status).toBe(403);
  });

  it("accepts the panel's own origin and Sec-Fetch-Site: same-origin", async () => {
    expect((await cookieClient.request("PATCH", "/api/v1/me", { theme: "dark" })).status).toBe(200);
    const response = await raw("/api/v1/me", { method: "PATCH", headers: { Cookie: cookieClient.cookie, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }, body: JSON.stringify({ theme: "system" }) });
    expect(response.status).toBe(200);
  });

  it("lets reads through from anywhere", async () => {
    expect((await cookieClient.request("GET", "/api/v1/me", undefined, { Origin: "https://evil.example" })).status).toBe(200);
  });

  it("exempts bearer requests that carry no cookie (no Origin needed)", async () => {
    const token = randomBytes(24).toString("base64url");
    await db.db.insert(schema.session).values({ id: randomUUID(), token, userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) });
    const response = await raw("/api/v1/me", { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ theme: "light" }) });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { user: { theme: string } }).user.theme).toBe("light");
  });
});

describe("security headers (A12)", () => {
  const expectBaseline = (headers: Headers) => {
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("permissions-policy")).toContain("camera=()");
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  };

  it("sets them on a page and on an API response", async () => {
    expectBaseline((await raw("/login")).headers);
    expectBaseline((await raw("/api/v1/health")).headers);
  });

  it("puts the request's nonce on every script tag, and uses a fresh one each time", async () => {
    const nonces: string[] = [];
    for (let i = 0; i < 2; i++) {
      const response = await raw("/login");
      const csp = response.headers.get("content-security-policy")!;
      const nonce = /'nonce-([^']+)'/.exec(csp)![1]!;
      nonces.push(nonce);
      const html = await response.text();
      const scripts = html.match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length).toBeGreaterThan(0);
      for (const tag of scripts) expect(tag, tag).toContain(`nonce="${nonce}"`);
    }
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  it("every signed-in page renders and its scripts carry the nonce (so Next's own scripts run under the CSP)", async () => {
    const admin = await signIn((await seedUser(db.db, "SecAdmin", "admin")).email);
    for (const page of ["/", "/shopping", "/calendar", "/finance", "/nutrition", "/smart-home", "/notifications", "/apps", "/server", "/admin", "/printer"]) {
      const response = await raw(page, { headers: { Cookie: admin.cookie } });
      expect(response.status, page).toBe(200);
      const nonce = /'nonce-([^']+)'/.exec(response.headers.get("content-security-policy")!)![1]!;
      const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length, page).toBeGreaterThan(0);
      for (const tag of scripts) expect(tag, `${page}: ${tag}`).toContain(`nonce="${nonce}"`);
    }
  });

  it("sends HSTS only when the request came in over HTTPS", async () => {
    expect((await raw("/api/v1/health")).headers.get("strict-transport-security")).toBeNull();
    expect((await raw("/api/v1/health", { headers: { "x-forwarded-proto": "https" } })).headers.get("strict-transport-security")).toContain("max-age=");
  });

  it("covers static build files with the header-only protections", async () => {
    const html = await (await raw("/login")).text();
    const asset = /\/_next\/static\/[^"']+\.js/.exec(html)?.[0];
    expect(asset).toBeTruthy();
    expect((await raw(asset!)).headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("session cookie", () => {
  it("is HttpOnly, SameSite=Lax, path /, 30 days, and Secure exactly when the panel address is https", async () => {
    const response = await raw("/api/auth/sign-in/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE_URL }, body: JSON.stringify({ email: user.email, password: PASSWORD }) });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((c) => c.includes("session_token="))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/Max-Age=2592000/i);
    // The test panel address is plain http, so no Secure flag and no __Secure- prefix.
    expect(BASE_URL.startsWith("http://")).toBe(true);
    expect(cookie).not.toMatch(/;\s*Secure/i);
  });
});

describe("rate limits (A14)", () => {
  it("limits sign-in attempts per address", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const response = await fetch(`${BASE_URL}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE_URL, "x-forwarded-for": ip }, body: JSON.stringify({ email: user.email, password: "wrong-password-1" }) });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(8).every((s) => s === 429)).toBe(true);
  });

  it("limits invite lookups with Retry-After and the contract's error body", async () => {
    const ip = randomIp();
    const token = "x".repeat(40);
    const replies = [];
    for (let i = 0; i < 12; i++) replies.push(await raw(`/api/v1/invites/${token}`, { headers: { "x-forwarded-for": ip } }));
    expect(replies.slice(0, 10).every((r) => r.status === 404)).toBe(true);
    expect(replies[10]!.status).toBe(429);
    expect(Number(replies[10]!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await replies[10]!.json()).toEqual({ error: "rate_limited" });
  });

  it("limits the mobile token exchange", async () => {
    const ip = randomIp();
    const body = JSON.stringify({ grant_type: "authorization_code", code: "c".repeat(43), code_verifier: "v".repeat(43), client_id: "nexus-android", redirect_uri: "nexus://auth" });
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await raw("/api/v1/auth/mobile/token", { method: "POST", headers: { "x-forwarded-for": ip, "Content-Type": "application/json" }, body })).status);
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses.slice(10).every((s) => s === 429)).toBe(true);
  });
});

describe("audit log", () => {
  it("records sign-in, failed sign-in and sign-out without secrets", async () => {
    const ip = randomIp();
    const post = (path: string, body: unknown, cookie = "") =>
      fetch(`${BASE_URL}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE_URL, "x-forwarded-for": ip, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    await post("/api/auth/sign-in/email", { email: user.email, password: "definitely-wrong-pw" });
    const ok = await post("/api/auth/sign-in/email", { email: user.email, password: PASSWORD });
    const cookie = ok.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    await post("/api/auth/sign-out", {}, cookie);

    const rows = (await db.pool.query(`select action, actor_id, meta, ip from audit_log where ip = $1 order by id`, [ip])).rows as { action: string; actor_id: string | null; meta: Record<string, unknown> }[];
    expect(rows.map((r) => r.action)).toEqual(["auth.sign_in_failed", "auth.sign_in", "auth.sign_out"]);
    expect(rows[0]!.actor_id).toBeNull();
    expect(rows[0]!.meta).toEqual({ email: user.email });
    expect(rows[1]!.actor_id).toBe(user.id);
    expect(JSON.stringify(rows)).not.toContain(PASSWORD);
    expect(JSON.stringify(rows)).not.toContain("definitely-wrong-pw");
  });
});
