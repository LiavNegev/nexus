import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeGoogle, type FakeGoogle } from "../../packages/core/src/testing/fake-google";
import { Client, PASSWORD, connect, seedUser } from "./helpers";

/** Linking Google from the Android app without a session cookie (ADR-025): hand-off, state, return page. */
const STATE_COOKIE = "panel_gcal_state";
const db = connect();
let fake: FakeGoogle;
beforeAll(async () => {
  fake = await startFakeGoogle(3202);
});
afterAll(async () => {
  await fake?.close();
  await db.pool.end();
});

async function appToken(name: string) {
  const user = await seedUser(db.db, name);
  const login = await new Client().post("/api/v1/auth/mobile/login", { email: user.email, password: PASSWORD, client_id: "nexus-android" });
  return { user, token: login.body.access_token as string };
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
/** The app opens the URL in a browser: same path, on the test server, with no cookies of its own. */
const asBrowser = (url: string, cookie = "") => new Client().request("GET", url.replace(/^https?:\/\/[^/]+/, ""), undefined, cookie ? { Cookie: cookie } : {});

describe("POST /calendar/oauth/mobile-start", () => {
  it("needs a bearer token and a real instance", async () => {
    expect((await new Client().post("/api/v1/calendar/oauth/mobile-start")).status).toBe(401);
    const { token } = await appToken(`GlA${randomUUID().slice(0, 4)}`);
    expect((await new Client().request("POST", `/api/v1/calendar/oauth/mobile-start?instance=${randomUUID()}`, {}, bearer(token))).status).toBe(404);
  });

  it("links Google through the one-time URL, with no session cookie", async () => {
    const { user, token } = await appToken(`GlB${randomUUID().slice(0, 4)}`);
    const started = await new Client().request("POST", "/api/v1/calendar/oauth/mobile-start", {}, bearer(token));
    expect(started.status).toBe(200);
    expect(started.headers.get("cache-control")).toBe("no-store");
    const url = started.body.url as string;
    expect(url).toMatch(/^https:\/\/panel\.test\.ts\.net:8443\/api\/v1\/calendar\/oauth\/start\?handoff=/);

    const start = await asBrowser(url);
    expect([302, 307]).toContain(start.status);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    expect(state).toBeTruthy();
    // The link is single use.
    expect((await asBrowser(url)).status).toBe(400);

    // A callback without the state cookie (a forged one) does not link anything.
    const forged = await asBrowser(`/api/v1/calendar/oauth/callback?code=good-code&state=${state}`);
    expect(forged.status).toBe(200);
    expect(forged.body).toMatch(/Could not link Google|לא הצלחנו לחבר/);

    const fresh = await new Client().request("POST", "/api/v1/calendar/oauth/mobile-start", {}, bearer(token));
    const start2 = await asBrowser(fresh.body.url);
    const state2 = new URL(start2.headers.get("location")!).searchParams.get("state")!;
    const done = await asBrowser(`/api/v1/calendar/oauth/callback?code=good-code&state=${state2}`, `${STATE_COOKIE}=${state2}`);
    expect(done.status).toBe(200);
    expect(done.headers.get("content-type")).toContain("text/html");
    expect(done.body).toMatch(/Google account linked|חשבון Google חובר/);
    const rows = await db.pool.query("SELECT refresh_token_enc FROM calendar_accounts WHERE user_id = $1", [user.id]);
    expect(rows.rows[0]?.refresh_token_enc).toBeTruthy();
    // The state is used up too.
    expect((await asBrowser(`/api/v1/calendar/oauth/callback?code=good-code&state=${state2}`, `${STATE_COOKIE}=${state2}`)).headers.get("location")).toContain("/login");
  });

  it("refuses an unknown or malformed hand-off", async () => {
    expect((await asBrowser("/api/v1/calendar/oauth/start?handoff=" + "a".repeat(43))).status).toBe(400);
    expect((await asBrowser("/api/v1/calendar/oauth/start?handoff=x")).status).toBe(400);
  });
});
