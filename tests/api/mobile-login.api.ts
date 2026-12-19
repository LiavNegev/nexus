import { createHmac, randomBytes } from "node:crypto";
import { schema } from "@panel/db";
import { afterAll, describe, expect, it } from "vitest";
import { Client, PASSWORD, connect, seedUser, signIn } from "./helpers";

/** In-app sign-in (ADR-025): password, optional second step, devices. */
const db = connect();
const RUN = randomBytes(3).toString("hex");
afterAll(async () => {
  await db.pool.end();
});

const login = (body: unknown, client = new Client()) => client.post("/api/v1/auth/mobile/login", body);
const creds = (email: string, password = PASSWORD) => ({ email, password, client_id: "nexus-android" });
const second = (body: unknown) => new Client().post("/api/v1/auth/mobile/login/two-factor", body);
const bearer = (token: string) => new Client().request("GET", "/api/v1/me", undefined, { Authorization: `Bearer ${token}` });
const rowsOf = async <T extends { userId: string }>(table: Promise<T[]>, userId: string) => (await table).filter((r) => r.userId === userId);
const audit = async (action: string) => (await db.db.select().from(schema.auditLog)).filter((r) => r.action === action);

function base32(text: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of text.toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(uri: string, offset = 0): string {
  const key = base32(new URL(uri).searchParams.get("secret")!);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

describe("POST /auth/mobile/login", () => {
  it("signs in with the right password and the token works as a bearer", async () => {
    const user = await seedUser(db.db, `Ml-${RUN}`);
    const response = await login(creds(user.email));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.body).toMatchObject({ two_factor_required: false, token_type: "Bearer", user: { id: user.id, email: user.email } });
    expect((await bearer(response.body.access_token)).status).toBe(200);
    expect((await audit("auth.mobile_login")).some((r) => r.actorId === user.id)).toBe(true);
  });

  it("answers the same 401 for a wrong password and an unknown e-mail", async () => {
    const user = await seedUser(db.db, `Mw-${RUN}`);
    const wrong = await login(creds(user.email, "not-the-password"));
    const unknown = await login(creds(`nobody-${RUN}@example.test`));
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual({ error: "invalid_credentials" });
    expect(unknown.body).toEqual(wrong.body);
    expect((await audit("auth.mobile_login_failed")).length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(await audit("auth.mobile_login_failed"))).not.toContain("not-the-password");
  });

  it("rejects a malformed body", async () => {
    expect((await login({ email: "a@b.test", password: "x" })).status).toBe(400);
    expect((await login({ ...creds("a@b.test"), extra: 1 })).status).toBe(400);
    expect((await login({ ...creds("not-an-email") })).status).toBe(400);
  });

  it("is rate limited per address", async () => {
    const client = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await login(creds(`rl${i}-${RUN}@example.test`), client)).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[11]).toBe(429);
  });
});

describe("two-step sign-in in the app", () => {
  async function userWithTwoFactor(name: string) {
    const user = await seedUser(db.db, `${name}-${RUN}`);
    const web = await signIn(user.email);
    const started = await web.post("/api/auth/two-factor/enable", { password: PASSWORD });
    expect(started.status).toBe(200);
    expect((await web.post("/api/auth/two-factor/verify-totp", { code: totp(started.body.totpURI) })).status).toBe(200);
    return { user, uri: started.body.totpURI as string, backupCodes: started.body.backupCodes as string[] };
  }

  it("asks for a code, accepts a right one once, and refuses the challenge afterwards", async () => {
    const { user, uri } = await userWithTwoFactor("Tf1");
    const first = await login(creds(user.email));
    expect(first.status).toBe(200);
    expect(first.body.two_factor_required).toBe(true);
    expect(first.body.access_token).toBeUndefined();
    const challenge = first.body.challenge as string;
    const stored = await rowsOf(db.db.select().from(schema.mobileLoginChallenges), user.id);
    expect(stored.some((r) => r.challengeHash === challenge)).toBe(false);

    expect((await second({ challenge, code: "000000" })).status).toBe(401);
    const done = await second({ challenge, code: totp(uri, 1) });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ token_type: "Bearer", user: { id: user.id } });
    expect((await bearer(done.body.access_token)).status).toBe(200);
    const reuse = await second({ challenge, code: totp(uri, -1) });
    expect(reuse.status).toBe(400);
    expect(reuse.body).toEqual({ error: "invalid_challenge" });
  });

  it("takes a backup code once", async () => {
    const { user, backupCodes } = await userWithTwoFactor("Tf2");
    const c1 = (await login(creds(user.email))).body.challenge;
    expect((await second({ challenge: c1, backup_code: backupCodes[0] })).status).toBe(200);
    const c2 = (await login(creds(user.email))).body.challenge;
    expect((await second({ challenge: c2, backup_code: backupCodes[0] })).status).toBe(401);
    expect((await second({ challenge: c2, backup_code: backupCodes[1] })).status).toBe(200);
  });

  it("burns the challenge after 5 wrong codes", async () => {
    const { user, uri } = await userWithTwoFactor("Tf3");
    const challenge = (await login(creds(user.email))).body.challenge;
    for (let i = 0; i < 5; i++) expect((await second({ challenge, code: "000000" })).status).toBe(401);
    const after = await second({ challenge, code: totp(uri, 1) });
    expect(after.status).toBe(400);
    expect(after.body.error).toBe("invalid_challenge");
  });

  it("refuses an expired challenge, an unknown one, and a body with both code kinds", async () => {
    const { user, uri } = await userWithTwoFactor("Tf4");
    const challenge = (await login(creds(user.email))).body.challenge;
    await db.pool.query("UPDATE mobile_login_challenges SET expires_at = now() - interval '1 second' WHERE user_id = $1", [user.id]);
    expect((await second({ challenge, code: totp(uri, 1) })).body).toEqual({ error: "invalid_challenge" });
    expect((await second({ challenge: "z".repeat(43), code: "123456" })).status).toBe(400);
    expect((await second({ challenge, code: "123456", backup_code: "abcde-fghij" })).status).toBe(400);
  });
});

describe("/me/devices", () => {
  const token = "f".repeat(40);
  it("registers per session, replaces the token, and deletes only own rows", async () => {
    const a = await seedUser(db.db, `Da-${RUN}`);
    const b = await seedUser(db.db, `Db-${RUN}`);
    const sa = (await login(creds(a.email))).body.access_token as string;
    const sb = (await login(creds(b.email))).body.access_token as string;
    const as = (t: string, method: string, path: string, body?: unknown) => new Client().request(method, path, body, { Authorization: `Bearer ${t}` });

    expect((await new Client().put("/api/v1/me/devices", { platform: "android", pushToken: token })).status).toBe(401);
    expect((await as(sa, "PUT", "/api/v1/me/devices", { platform: "ios", pushToken: token })).status).toBe(400);

    const first = await as(sa, "PUT", "/api/v1/me/devices", { platform: "android", pushToken: token, appVersionCode: 2 });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ platform: "android", appVersionCode: 2 });
    const again = await as(sa, "PUT", "/api/v1/me/devices", { platform: "android", pushToken: "g".repeat(40) });
    expect(again.body.id).toBe(first.body.id);
    const rows = await rowsOf(db.db.select().from(schema.mobileDevices), a.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.pushToken).toBe("g".repeat(40));

    expect((await as(sb, "DELETE", `/api/v1/me/devices/${first.body.id}`)).status).toBe(404);
    expect((await as(sa, "DELETE", "/api/v1/me/devices/not-a-uuid")).status).toBe(404);
    expect((await as(sa, "DELETE", `/api/v1/me/devices/${first.body.id}`)).status).toBe(204);
    expect((await as(sa, "DELETE", `/api/v1/me/devices/${first.body.id}`)).status).toBe(404);
  });

  it("disappears with the session", async () => {
    const user = await seedUser(db.db, `Ds-${RUN}`);
    const t = (await login(creds(user.email))).body.access_token as string;
    await new Client().request("PUT", "/api/v1/me/devices", { platform: "android", pushToken: token }, { Authorization: `Bearer ${t}` });
    expect(await rowsOf(db.db.select().from(schema.mobileDevices), user.id)).toHaveLength(1);
    await db.pool.query("DELETE FROM session WHERE user_id = $1", [user.id]);
    expect(await rowsOf(db.db.select().from(schema.mobileDevices), user.id)).toHaveLength(0);
  });
});
