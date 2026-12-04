import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, Client, connect, randomIp, seedUser, signIn } from "./helpers";

/** The Android sign-in (ADR-008): consent page, one-time code, PKCE exchange, bearer, revoke. */
const db = connect();
let user: { id: string; name: string; email: string };
let browser: Client;

beforeAll(async () => {
  user = await seedUser(db.db, "MobileUser");
  browser = await signIn(user.email);
});

afterAll(async () => {
  await db.pool.end();
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

const authorizeQuery = (challenge: string, state: string, overrides: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: "code", client_id: "nexus-android", redirect_uri: "nexus://auth", code_challenge_method: "S256", code_challenge: challenge, state, ...overrides });

const send = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  fetch(`${BASE_URL}${path}`, { redirect: "manual", ...init, headers: { "x-forwarded-for": randomIp(), ...init.headers } });

/** Presses a button on the consent form the way a browser would. */
const decide = (query: URLSearchParams, decision: "allow" | "deny", headers: Record<string, string> = {}) => {
  const form = new URLSearchParams(query);
  form.set("decision", decision);
  return send("/oauth/mobile/decision", { method: "POST", headers: { Cookie: browser.cookie, Origin: BASE_URL, "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: form.toString() });
};

const exchange = (code: string, verifier: string) =>
  send("/api/v1/auth/mobile/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: "nexus-android", redirect_uri: "nexus://auth" }) });

async function issueCode(state = "state-123") {
  const { verifier, challenge } = pkce();
  const query = authorizeQuery(challenge, state);
  const response = await decide(query, "allow");
  expect(response.status).toBe(303);
  const location = new URL(response.headers.get("location")!, BASE_URL);
  return { verifier, code: location.searchParams.get("code")!, state: location.searchParams.get("state"), location: response.headers.get("location")!, query };
}

describe("consent page", () => {
  it("sends a signed-out visitor to the login page and keeps the request in ?next=", async () => {
    const query = authorizeQuery(pkce().challenge, "s1");
    const response = await send(`/oauth/mobile/authorize?${query}`);
    expect([302, 303, 307]).toContain(response.status);
    const location = response.headers.get("location")!;
    expect(location.startsWith("/login?next=")).toBe(true);
    expect(decodeURIComponent(location.slice("/login?next=".length))).toContain("/oauth/mobile/authorize?");
  });

  it("shows the signed-in user and the consent form, and lets the form redirect to nexus://", async () => {
    const response = await send(`/oauth/mobile/authorize?${authorizeQuery(pkce().challenge, "s2")}`, { headers: { Cookie: browser.cookie } });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(user.email);
    expect(html).toContain('action="/oauth/mobile/decision"');
    expect(response.headers.get("content-security-policy")).toContain("form-action 'self' nexus:");
    // Other pages keep the strict form-action.
    expect((await send("/login")).headers.get("content-security-policy")).toContain("form-action 'self';");
  });

  it.each([
    ["redirect_uri", "https://evil.example/cb"],
    ["redirect_uri", "nexus://auth/extra"],
    ["client_id", "other-app"],
    ["response_type", "token"],
    ["code_challenge_method", "plain"],
    ["code_challenge", "tooshort"],
    ["state", ""],
  ])("shows an error page and never redirects for a bad %s", async (field, value) => {
    const response = await send(`/oauth/mobile/authorize?${authorizeQuery(pkce().challenge, "s3", { [field]: value })}`, { headers: { Cookie: browser.cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).not.toContain('action="/oauth/mobile/decision"');
  });
});

describe("decision", () => {
  it("Allow redirects to the same-origin return page with a code and the state", async () => {
    const { location, code, state } = await issueCode("my-state");
    expect(location.startsWith("/oauth/mobile/return?code=")).toBe(true);
    expect(code.length).toBeGreaterThanOrEqual(43);
    expect(state).toBe("my-state");
  });

  it("Deny redirects with error=access_denied and the state", async () => {
    const response = await decide(authorizeQuery(pkce().challenge, "deny-state"), "deny");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/oauth/mobile/return?error=access_denied&state=deny-state");
  });

  it("the return page offers an intent link and a nexus:// fallback, uncached and without referrer", async () => {
    const { code } = await issueCode("ret-state");
    const response = await send(`/oauth/mobile/return?code=${code}&state=ret-state`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = (await response.text()).replaceAll("&amp;", "&");
    expect(html).toContain(`href="intent://auth?code=${code}&state=ret-state#Intent;scheme=nexus;package=io.github.liavnegev.nexus;end"`);
    expect(html).toContain(`href="nexus://auth?code=${code}&state=ret-state"`);
  });

  it("the return page shows the denied result and refuses junk", async () => {
    const denied = await (await send("/oauth/mobile/return?error=access_denied&state=s")).text();
    expect(denied).toContain("intent://auth?error=access_denied");
    for (const query of ["code=short&state=s", "code=%22%3E%3Cscript%3E&state=s", "error=boom&state=s", "state=s"]) {
      const html = await (await send(`/oauth/mobile/return?${query}`)).text();
      expect(html).not.toContain("intent://");
    }
  });

  it("refuses a cross-origin submit and invalid parameters", async () => {
    expect((await decide(authorizeQuery(pkce().challenge, "x"), "allow", { Origin: "https://evil.example" })).status).toBe(403);
    expect((await decide(authorizeQuery(pkce().challenge, "x", { redirect_uri: "https://evil.example" }), "allow")).status).toBe(400);
  });

  it("stores only a hash of the code, expiring in about a minute", async () => {
    const { code } = await issueCode();
    const rows = (await db.pool.query(`select identifier, value, expires_at from verification where identifier like 'mobile-code:%' order by created_at desc limit 5`)).rows as { identifier: string; value: string; expires_at: Date }[];
    expect(rows.some((r) => r.identifier.includes(code) || r.value.includes(code))).toBe(false);
    const row = rows.find((r) => r.identifier === `mobile-code:${createHash("sha256").update(code).digest("hex")}`)!;
    expect(row).toBeTruthy();
    expect(JSON.parse(row.value)).toMatchObject({ userId: user.id });
    const ttl = row.expires_at.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(30_000);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });
});

describe("token exchange", () => {
  it("full flow: code -> bearer token -> /me -> revoke -> 401", async () => {
    const { verifier, code } = await issueCode();
    const response = await exchange(code, verifier);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { access_token: string; token_type: string; expires_at: string; user: { id: string; email: string } };
    expect(body.token_type).toBe("Bearer");
    expect(body.user).toMatchObject({ id: user.id, email: user.email });
    expect(new Date(body.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

    const bearer = { Authorization: `Bearer ${body.access_token}` };
    const me = await send("/api/v1/me", { headers: bearer });
    expect(me.status).toBe(200);
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe(user.email);

    const session = (await db.pool.query(`select user_agent from session where token = $1`, [body.access_token])).rows[0] as { user_agent: string };
    expect(session.user_agent).toBe("Nexus Android");

    // No Origin and no cookie: allowed for bearer requests.
    expect((await send("/api/v1/auth/mobile/revoke", { method: "POST", headers: bearer })).status).toBe(204);
    expect((await send("/api/v1/me", { headers: bearer })).status).toBe(401);
  });

  it("rejects a wrong verifier and burns the code", async () => {
    const { verifier, code } = await issueCode();
    const wrong = await exchange(code, randomBytes(32).toString("base64url"));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: "invalid_grant" });
    expect((await exchange(code, verifier)).status).toBe(400);
  });

  it("rejects a reused code", async () => {
    const { verifier, code } = await issueCode();
    expect((await exchange(code, verifier)).status).toBe(200);
    expect((await exchange(code, verifier)).status).toBe(400);
  });

  it("rejects an expired code", async () => {
    const { verifier, code } = await issueCode();
    await db.pool.query(`update verification set expires_at = now() - interval '1 second' where identifier = $1`, [`mobile-code:${createHash("sha256").update(code).digest("hex")}`]);
    expect((await exchange(code, verifier)).status).toBe(400);
  });

  it("validates the body", async () => {
    const response = await send("/api/v1/auth/mobile/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "password" }) });
    expect(response.status).toBe(400);
  });

  it("revoke needs a session", async () => {
    expect((await send("/api/v1/auth/mobile/revoke", { method: "POST" })).status).toBe(401);
  });
});

describe("audit", () => {
  it("records the token being issued and revoked", async () => {
    const { verifier, code } = await issueCode();
    const body = (await (await exchange(code, verifier)).json()) as { access_token: string };
    await send("/api/v1/auth/mobile/revoke", { method: "POST", headers: { Authorization: `Bearer ${body.access_token}` } });
    const rows = (await db.pool.query(`select action, meta from audit_log where actor_id = $1 and action like 'auth.mobile_%'`, [user.id])).rows as { action: string; meta: object }[];
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(["auth.mobile_token_issued", "auth.mobile_token_revoked"]));
    expect(JSON.stringify(rows)).not.toContain(body.access_token);
    expect(JSON.stringify(rows)).not.toContain(code);
  });
});
