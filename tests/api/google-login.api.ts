import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvite } from "../../packages/core/src/invites";
import { startFakeGoogle, type FakeGoogle } from "../../packages/core/src/testing/fake-google";
import { BASE_URL, Client, connect, randomIp, seedUser } from "./helpers";

/**
 * Sign in with Google over real HTTP, against the fake Google (no credentials, no internet).
 * The test plays the browser: it starts the flow, then "returns from Google" by calling the
 * callback with the state it was given and the fake's good code.
 */
const FAKE_PORT = 3202;
const OFF_PORT = 3203;
const HTTPS_ORIGIN = "https://panel.test.ts.net:8443";
// Every Google identity here is unique per run. Other test files seed users such as "Second" or
// "Stranger" (`<name>@example.test`), and test files run in varying order: a fixed address could
// belong to an existing user, and Google would then (correctly) sign that person in.
const RUN = randomBytes(4).toString("hex");
const mail = (name: string) => `${name}-${RUN}@example.test`;
const STRANGER = mail("nobody");
const STRANGER2 = mail("nobody2");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const db = connect();
let fake: FakeGoogle;
let admin: { id: string; email: string };
let sub = 0;

const cookieHeader = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => c && !c.endsWith("="))
    .join("; ");

interface Flow {
  /** Cookies the browser holds on the way to Google (state, and the invite marker if any). */
  cookies: string;
  state: string;
  authorizeUrl: URL;
}

/** "Continue with Google" (login page) or "Accept with Google" (invite page, when `inviteToken` is given). */
async function startFlow(options: { next?: string; inviteToken?: string; ip?: string } = {}): Promise<Flow> {
  const ip = options.ip ?? randomIp();
  const common = { Origin: BASE_URL, "x-forwarded-for": ip, "x-forwarded-proto": "https", "Content-Type": "application/json" };
  const response = options.inviteToken
    ? await fetch(`${BASE_URL}/invite/${options.inviteToken}/google`, { method: "POST", headers: common, body: "{}" })
    : await fetch(`${BASE_URL}/api/auth/sign-in/social`, {
        method: "POST",
        headers: common,
        body: JSON.stringify({ provider: "google", callbackURL: options.next ?? "/", newUserCallbackURL: options.next ?? "/", errorCallbackURL: "/login" }),
      });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { url: string };
  const authorizeUrl = new URL(body.url);
  return { cookies: cookieHeader(response.headers), state: authorizeUrl.searchParams.get("state")!, authorizeUrl };
}

function identity(email: string, overrides: Partial<FakeGoogle["identity"]> = {}) {
  fake.identity = { sub: `google-sub-${++sub}`, email, email_verified: true, name: "Google Person", ...overrides };
}

async function comeBack(flow: Flow, ip = randomIp()) {
  const response = await fetch(`${BASE_URL}/api/auth/callback/google?code=good-code&state=${flow.state}`, {
    redirect: "manual",
    headers: { Cookie: flow.cookies, "x-forwarded-for": ip },
  });
  const location = response.headers.get("location") ?? "";
  return { status: response.status, location, session: new Client(cookieHeader(response.headers)), signedIn: cookieHeader(response.headers).includes("session_token") };
}

// Filtering in JS keeps drizzle-orm out of this package's dependencies; the tables are tiny here.
const userByEmail = async (email: string) => (await db.db.select().from(schema.user)).find((u) => u.email === email);
const auditFor = async (userId: string, action: string) => (await db.db.select().from(schema.auditLog)).filter((row) => row.actorId === userId && row.action === action);
const googleAccount = async (userId: string) => (await db.db.select().from(schema.account)).find((a) => a.userId === userId && a.providerId === "google");
const inviteById = async (id: string) => (await db.db.select().from(schema.invites)).find((row) => row.id === id);
const instancesOf = async (ownerId: string) => (await db.db.select().from(schema.moduleInstances)).filter((row) => row.ownerId === ownerId);

beforeAll(async () => {
  fake = await startFakeGoogle(FAKE_PORT);
  admin = await seedUser(db.db, "GAdmin", "admin");
});

afterAll(async () => {
  await fake.close();
  await db.pool.end();
});

describe("flag and enablement", () => {
  let off: ChildProcess | null = null;
  afterAll(() => off?.kill("SIGTERM"));

  it("flag off: no provider, no button", async () => {
    off = spawn(path.join(root, "apps/web/node_modules/.bin/next"), ["start", "-p", String(OFF_PORT), "-H", "127.0.0.1"], {
      cwd: path.join(root, "apps/web"),
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: process.env.API_TEST_DATABASE_URL,
        BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
        BETTER_AUTH_URL: `http://127.0.0.1:${OFF_PORT}`,
        PANEL_URL: `http://127.0.0.1:${OFF_PORT}`,
        APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        GOOGLE_CLIENT_ID: "x",
        GOOGLE_CLIENT_SECRET: "y",
        PANEL_TRUSTED_ORIGINS: HTTPS_ORIGIN,
        FEATURE_GOOGLE_LOGIN: "false",
      },
      stdio: "ignore",
    });
    const base = `http://127.0.0.1:${OFF_PORT}`;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${base}/api/v1/health`)).ok) break;
      } catch {
        // not up yet
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    const start = await fetch(`${base}/api/auth/sign-in/social`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, "x-forwarded-for": randomIp() }, body: JSON.stringify({ provider: "google", callbackURL: "/" }) });
    expect(start.status).toBeGreaterThanOrEqual(400);
    const callback = await fetch(`${base}/api/auth/callback/google?code=x&state=y`, { redirect: "manual", headers: { "x-forwarded-for": randomIp() } });
    expect(callback.headers.get("location") ?? "").toMatch(/error=/);
    const page = await (await fetch(`${base}/login`, { headers: { "x-forwarded-proto": "https" } })).text();
    // All messages ship in the page payload, so look for the rendered button element, not the text.
    expect(page).not.toContain(">המשך עם Google<");
    expect((await fetch(`${base}/invite/${"a".repeat(43)}/google`, { method: "POST", headers: { Origin: base, "x-forwarded-for": randomIp() } })).status).toBe(404);
  });

  it("flag on: login page shows the button on https, and a link to the https address on http", async () => {
    const onHttps = await (await fetch(`${BASE_URL}/login?next=/shopping`, { headers: { "x-forwarded-proto": "https" } })).text();
    expect(onHttps).toContain(">המשך עם Google<");
    const onHttp = await (await fetch(`${BASE_URL}/login?next=/shopping`)).text();
    expect(onHttp).not.toContain(">המשך עם Google<");
    expect(onHttp).toContain(`${HTTPS_ORIGIN}/login?next=%2Fshopping`);
  });
});

describe("existing users", () => {
  it("sign in by matching e-mail, get linked, tokens are encrypted, audit lines are written", async () => {
    const user = await seedUser(db.db, "GExisting");
    identity(user.email);
    const flow = await startFlow();
    // Scopes: identity only; the redirect address is the https one; PKCE and state are on.
    expect(flow.authorizeUrl.searchParams.get("scope")!.split(/[ +]/).sort()).toEqual(["email", "openid", "profile"]);
    expect(flow.authorizeUrl.searchParams.get("redirect_uri")).toBe(`${HTTPS_ORIGIN}/api/auth/callback/google`);
    expect(flow.authorizeUrl.searchParams.get("code_challenge_method")).toBe("S256");

    const back = await comeBack(flow);
    expect(back.status).toBe(302);
    expect(back.location).toBe("/");
    expect(back.signedIn).toBe(true);
    expect(fake.lastCodeExchange.redirect_uri).toBe(`${HTTPS_ORIGIN}/api/auth/callback/google`);
    expect(fake.lastCodeExchange.code_verifier).toBeTruthy();
    const me = await back.session.get("/api/v1/me");
    expect(me.body.user.email).toBe(user.email);

    const account = await googleAccount(user.id);
    expect(account?.accountId).toBe(fake.identity.sub);
    // Tokens at rest are not the plain values the fake handed out.
    expect(account?.accessToken).toBeTruthy();
    expect(fake.issued).not.toContain(account!.accessToken);
    expect(account!.idToken!.startsWith("v1:")).toBe(true);
    expect(account!.idToken).not.toContain("eyJ");

    expect((await auditFor(user.id, "auth.sign_in")).some((row) => (row.meta as { method?: string }).method === "google")).toBe(true);
    expect(await auditFor(user.id, "auth.account_linked")).toHaveLength(1);

    // A second sign-in works and does not link again.
    const again = await comeBack(await startFlow());
    expect(again.signedIn).toBe(true);
    expect(await auditFor(user.id, "auth.account_linked")).toHaveLength(1);
    expect(await auditFor(user.id, "auth.sign_in")).toHaveLength(2);
  });

  it("an unverified Google e-mail never signs in or links", async () => {
    const user = await seedUser(db.db, "GUnverified");
    identity(user.email, { email_verified: false });
    const back = await comeBack(await startFlow());
    expect(back.signedIn).toBe(false);
    expect(back.location).toContain("error=");
    expect(await googleAccount(user.id)).toBeUndefined();
  });

  it("keeps ?next= through the round trip, and refuses an external one", async () => {
    const user = await seedUser(db.db, "GNext");
    identity(user.email);
    const next = "/oauth/mobile/authorize?response_type=code&client_id=nexus-android&state=abc";
    const back = await comeBack(await startFlow({ next }));
    expect(back.location).toBe(next);

    const bad = await fetch(`${BASE_URL}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL, "x-forwarded-for": randomIp() },
      body: JSON.stringify({ provider: "google", callbackURL: "https://evil.example/steal" }),
    });
    expect(bad.status).toBe(403);
    // The login page itself drops an absolute ?next= before it ever reaches Google: the form gets "/".
    // (The raw URL still appears in Next's router state, which is only the address being shown.)
    const page = await (await fetch(`${BASE_URL}/login?next=https://evil.example/x`, { headers: { "x-forwarded-proto": "https" } })).text();
    expect(page).toMatch(/\\"next\\":\\"\/\\"/);
    expect(page).not.toMatch(/\\"next\\":\\"https?:/);
    expect(page).not.toContain('href="https://evil.example');
    // And the same-origin path survives.
    const good = await (await fetch(`${BASE_URL}/login?next=%2Fshopping`, { headers: { "x-forwarded-proto": "https" } })).text();
    expect(good).toMatch(/\\"next\\":\\"\/shopping\\"/);
  });
});

describe("people without an account", () => {
  it("a Google account nobody invited is refused with a friendly redirect and creates nothing", async () => {
    identity(STRANGER);
    const back = await comeBack(await startFlow());
    expect(back.status).toBe(302);
    expect(back.location).toContain("error=NO_NEXUS_ACCOUNT");
    expect(back.signedIn).toBe(false);
    expect(await userByEmail(STRANGER)).toBeUndefined();
    const page = await (await fetch(`${BASE_URL}/login?error=NO_NEXUS_ACCOUNT`)).text();
    expect(page).toContain(">אין חשבון Nexus");
  });

  it("an unverified e-mail is refused even for a stranger", async () => {
    identity(STRANGER2, { email_verified: false });
    const back = await comeBack(await startFlow());
    expect(back.signedIn).toBe(false);
    expect(await userByEmail(STRANGER2)).toBeUndefined();
  });
});

describe("invites with Google", () => {
  it("creates the user with the invite's role, consumes the invite, and cannot be reused", async () => {
    const { token, invite } = await createInvite(db.db, { createdBy: admin.id, role: "admin" });
    identity(mail("invited"));
    const flow = await startFlow({ inviteToken: token });
    // The token travels in a cookie that only the callback path gets, never in a URL.
    expect(flow.authorizeUrl.toString()).not.toContain(token);
    expect(flow.cookies).toContain("nexus_google_invite=");
    const back = await comeBack(flow);
    expect(back.signedIn).toBe(true);

    const created = await userByEmail(mail("invited"));
    expect(created?.role).toBe("admin");
    const row = await inviteById(invite.id);
    expect(row?.usedAt).not.toBeNull();
    expect(row?.usedBy).toBe(created!.id);
    const instances = await instancesOf(created!.id);
    expect(instances.length).toBeGreaterThan(0);
    expect(await auditFor(created!.id, "invite.accept")).toHaveLength(1);

    // Same invite, another Google person: the page refuses to start, and a replayed marker is useless.
    const reuse = await fetch(`${BASE_URL}/invite/${token}/google`, { method: "POST", headers: { Origin: BASE_URL, "x-forwarded-proto": "https", "x-forwarded-for": randomIp() } });
    expect(reuse.status).toBe(404);
    identity(mail("second"));
    const plain = await startFlow();
    const marker = flow.cookies.split("; ").find((c) => c.startsWith("nexus_google_invite="))!;
    const replay = await comeBack({ ...plain, cookies: `${plain.cookies}; ${marker}` });
    expect(replay.signedIn).toBe(false);
    expect(await userByEmail(mail("second"))).toBeUndefined();
  });

  it("an invite for another e-mail address refuses the Google account and stays usable", async () => {
    const { token, invite } = await createInvite(db.db, { createdBy: admin.id, email: mail("meant-for") });
    identity(mail("someone-else"));
    const back = await comeBack(await startFlow({ inviteToken: token }));
    expect(back.signedIn).toBe(false);
    expect(back.location).toContain("error=NO_NEXUS_ACCOUNT");
    expect(await userByEmail(mail("someone-else"))).toBeUndefined();
    const row = await inviteById(invite.id);
    expect(row?.usedAt).toBeNull();

    // The right person gets in, as a member.
    identity(mail("meant-for"));
    const ok = await comeBack(await startFlow({ inviteToken: token }));
    expect(ok.signedIn).toBe(true);
    expect((await userByEmail(mail("meant-for")))?.role).toBe("member");
  });

  it("an expired invite does not start, and an unverified Google e-mail is refused", async () => {
    const old = await createInvite(db.db, { createdBy: admin.id, now: new Date(Date.now() - 30 * 86_400_000) });
    expect((await fetch(`${BASE_URL}/invite/${old.token}/google`, { method: "POST", headers: { Origin: BASE_URL, "x-forwarded-proto": "https", "x-forwarded-for": randomIp() } })).status).toBe(404);
    const { token } = await createInvite(db.db, { createdBy: admin.id });
    identity(mail("unverified-invitee"), { email_verified: false });
    const back = await comeBack(await startFlow({ inviteToken: token }));
    expect(back.signedIn).toBe(false);
    expect(await userByEmail(mail("unverified-invitee"))).toBeUndefined();
  });

  it("the invite route refuses a plain-http address", async () => {
    const { token } = await createInvite(db.db, { createdBy: admin.id });
    const response = await fetch(`${BASE_URL}/invite/${token}/google`, { method: "POST", headers: { Origin: BASE_URL, "x-forwarded-for": randomIp() } });
    expect(response.status).toBe(400);
  });
});

describe("unlinking", () => {
  it("is refused without a password, allowed with one, and audited", async () => {
    // Google-only user (created through an invite): no password, cannot unlink.
    const { token } = await createInvite(db.db, { createdBy: admin.id });
    identity(mail("google-only"));
    const only = await comeBack(await startFlow({ inviteToken: token }));
    const onlyUser = (await userByEmail(mail("google-only")))!;
    const onlyAccount = (await googleAccount(onlyUser.id))!;
    const refused = await only.session.post("/api/auth/unlink-account", { accountId: onlyAccount.id });
    expect(refused.status).toBe(400);
    expect(await googleAccount(onlyUser.id)).toBeDefined();

    // A user with a password and Google can drop Google.
    const both = await seedUser(db.db, "GBoth");
    identity(both.email);
    const session = (await comeBack(await startFlow())).session;
    const account = (await googleAccount(both.id))!;
    const done = await session.post("/api/auth/unlink-account", { accountId: account.id });
    expect(done.status).toBe(200);
    expect(await googleAccount(both.id)).toBeUndefined();
    expect(await auditFor(both.id, "auth.account_unlinked")).toHaveLength(1);
  });
});
