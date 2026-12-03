import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, connect, cookieFrom, PASSWORD, seedUser, signIn } from "./helpers";

/** Settings page backend (ADR-021): own profile, e-mail, password, display, registration mode. */
const db = connect();
const q = (text: string, params: unknown[] = []) => db.pool.query(text, params);
const mode = async () => ((await q(`select value from system_state where key = 'registration.mode'`)).rows[0]?.value as { mode?: string } | undefined)?.mode ?? "invite_only";

let admin: Client;
let adminId: string;
let alice: Client;
let aliceId: string;
let bob: Client;
let bobId: string;
let bobEmail: string;

beforeAll(async () => {
  // Earlier files left admins behind: make this file's the only one.
  await q(`update "user" set role = 'member'`);
  await q(`delete from system_state where key = 'registration.mode'`);
  const a = await seedUser(db.db, "SetAdmin", "admin");
  adminId = a.id;
  admin = await signIn(a.email);
  const al = await seedUser(db.db, "SetAlice");
  aliceId = al.id;
  alice = await signIn(al.email);
  const b = await seedUser(db.db, "SetBob");
  bobId = b.id;
  bobEmail = b.email;
  bob = await signIn(b.email);
}, 60_000);

afterAll(async () => {
  await q(`delete from system_state where key = 'registration.mode'`);
  await db.pool.end();
});

const userRow = async (id: string) => (await q(`select name, email, role, username, time_format, date_format, week_start from "user" where id = $1`, [id])).rows[0] as Record<string, string | null>;
const auditRows = async (actorId: string, action: string) => (await q(`select action, target, meta from audit_log where actor_id = $1 and action = $2`, [actorId, action])).rows as { target: string | null; meta: Record<string, unknown> }[];

describe("PATCH /me: username and display formats", () => {
  it("GET returns the new fields with their defaults", async () => {
    const me = await alice.get("/api/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ username: null, timeFormat: "24h", dateFormat: "dmy", weekStart: "sunday" });
  });

  it("saves a valid username lower-cased, the three formats, and returns them", async () => {
    const reply = await alice.patch("/api/v1/me", { username: "Alice.Home", timeFormat: "12h", dateFormat: "ymd", weekStart: "monday" });
    expect(reply.status).toBe(200);
    expect(reply.body.user).toMatchObject({ username: "alice.home", timeFormat: "12h", dateFormat: "ymd", weekStart: "monday" });
    expect((await alice.get("/api/v1/me")).body.user).toMatchObject({ username: "alice.home", timeFormat: "12h", weekStart: "monday" });
    expect(await userRow(aliceId)).toMatchObject({ username: "alice.home", time_format: "12h", date_format: "ymd", week_start: "monday" });
  });

  it("rejects usernames that break the pattern, and bad format values", async () => {
    for (const username of ["ab", "-bad-start", "bad-end-", "has space", "x".repeat(33), "UPPER CASE", "dots..ok?"]) {
      expect((await alice.patch("/api/v1/me", { username })).status, username).toBe(400);
    }
    expect((await alice.patch("/api/v1/me", { timeFormat: "13h" })).status).toBe(400);
    expect((await alice.patch("/api/v1/me", { weekStart: "friday" })).status).toBe(400);
    expect((await userRow(aliceId))!.username).toBe("alice.home");
  });

  it("answers 409 username_taken, in any case, and the owner keeps it", async () => {
    for (const username of ["alice.home", "ALICE.HOME"]) {
      const reply = await bob.patch("/api/v1/me", { username });
      expect(reply.status).toBe(409);
      expect(reply.body).toEqual({ error: "username_taken" });
    }
    expect((await userRow(bobId))!.username).toBeNull();
    // Saving the same name again is not a conflict with oneself.
    expect((await alice.patch("/api/v1/me", { username: "Alice.Home" })).status).toBe(200);
  });

  it("null removes the username, which frees it for others", async () => {
    expect((await alice.patch("/api/v1/me", { username: null })).body.user.username).toBeNull();
    expect((await bob.patch("/api/v1/me", { username: "alice.home" })).status).toBe(200);
    expect((await bob.patch("/api/v1/me", { username: null })).status).toBe(200);
  });
});

describe("a user cannot edit another user's account", () => {
  it("fields that would target someone else (or change role/e-mail) are rejected, and nothing changes", async () => {
    const before = await userRow(bobId);
    for (const body of [{ id: bobId, name: "Hacked" }, { userId: bobId, name: "Hacked" }, { email: "hacked@example.test" }, { role: "admin" }, { id: bobId, username: "hacked" }]) {
      expect((await alice.patch("/api/v1/me", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await userRow(bobId)).toEqual(before);
    expect((await userRow(aliceId))!.role).toBe("member");
  });

  it("a member gets 404 from the admin user endpoints", async () => {
    expect((await alice.patch(`/api/v1/admin/users/${bobId}`, { role: "admin" })).status).toBe(404);
    expect((await alice.delete(`/api/v1/admin/users/${bobId}`)).status).toBe(404);
    expect((await userRow(bobId))!.role).toBe("member");
  });

  it("a successful PATCH changes only the caller's own row", async () => {
    const before = await userRow(bobId);
    expect((await alice.patch("/api/v1/me", { name: "Alice Renamed" })).status).toBe(200);
    expect(await userRow(bobId)).toEqual(before);
    expect((await userRow(aliceId))!.name).toBe("Alice Renamed");
  });
});

describe("POST /me/email (no SMTP configured)", () => {
  it("is refused when signed out", async () => {
    expect((await new Client().post("/api/v1/me/email", { email: "x@example.test", currentPassword: PASSWORD })).status).toBe(401);
  });

  it("wrong current password: 403 wrong_password, nothing changes", async () => {
    const reply = await alice.post("/api/v1/me/email", { email: "alice.new@example.test", currentPassword: "not-the-password" });
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({ error: "wrong_password" });
    expect((await userRow(aliceId))!.email).toBe("setalice@example.test");
  });

  it("an address used by someone else (any case): 409 email_taken", async () => {
    for (const email of [bobEmail, bobEmail.toUpperCase()]) {
      const reply = await alice.post("/api/v1/me/email", { email, currentPassword: PASSWORD });
      expect(reply.status).toBe(409);
      expect(reply.body).toEqual({ error: "email_taken" });
    }
  });

  it("an invalid address is a 400", async () => {
    expect((await alice.post("/api/v1/me/email", { email: "nope", currentPassword: PASSWORD })).status).toBe(400);
    expect((await alice.post("/api/v1/me/email", { email: "a@example.test", currentPassword: PASSWORD, userId: bobId })).status).toBe(400);
  });

  it("success applies at once, lower-cases, audits, and the new address signs in", async () => {
    const reply = await alice.post("/api/v1/me/email", { email: "Alice.New@Example.test", currentPassword: PASSWORD });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ status: "changed", email: "alice.new@example.test" });
    expect(await userRow(aliceId)).toMatchObject({ email: "alice.new@example.test" });
    const rows = await auditRows(aliceId, "user.email_change");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.meta).toMatchObject({ from: "setalice@example.test", to: "alice.new@example.test" });
    await signIn("alice.new@example.test");
    alice = await signIn("alice.new@example.test");
  });
});

describe("GET /me/email/verify (the link a mailed change would use)", () => {
  const plant = async (userId: string, email: string, token: string, expires = new Date(Date.now() + 3_600_000)) => {
    await q(`delete from verification where identifier = $1`, [`email-change:${userId}`]);
    await q(`insert into verification (id, identifier, value, expires_at) values ($1, $2, $3, $4)`, [randomUUID(), `email-change:${userId}`, `${createHash("sha256").update(token).digest("hex")}|${email}`, expires]);
  };
  const open = (token: string) => new Client().request("GET", `/api/v1/me/email/verify?token=${encodeURIComponent(token)}`);

  it("needs no session: applies once, redirects to ?email=changed, audits, and a second use is invalid", async () => {
    const token = randomBytes(32).toString("base64url");
    await plant(bobId, "bob.verified@example.test", token);
    const reply = await open(token);
    expect(reply.status).toBe(303);
    expect(new URL(reply.headers.get("location")!, "http://x").pathname + new URL(reply.headers.get("location")!, "http://x").search).toBe("/settings?email=changed");
    expect((await userRow(bobId))!.email).toBe("bob.verified@example.test");
    expect((await q(`select email_verified from "user" where id = $1`, [bobId])).rows[0].email_verified).toBe(true);
    expect(await auditRows(bobId, "user.email_change")).toHaveLength(1);
    const again = await open(token);
    expect(again.status).toBe(303);
    expect(again.headers.get("location")).toContain("email=invalid");
  });

  it("an expired or unknown token changes nothing", async () => {
    const token = randomBytes(32).toString("base64url");
    await plant(bobId, "bob.late@example.test", token, new Date(Date.now() - 1000));
    expect((await open(token)).headers.get("location")).toContain("email=invalid");
    expect((await open(randomBytes(32).toString("base64url"))).headers.get("location")).toContain("email=invalid");
    expect((await userRow(bobId))!.email).toBe("bob.verified@example.test");
  });
});

describe("POST /me/password", () => {
  const body = (over: Record<string, unknown> = {}) => ({ currentPassword: PASSWORD, newPassword: "a-Brand-new-passphrase-42", ...over });

  it("wrong current password: 403 wrong_password", async () => {
    const reply = await bob.post("/api/v1/me/password", body({ currentPassword: "not-the-password" }));
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({ error: "wrong_password" });
  });

  it("a weak new password: 400 weak_password with reasons, and the old one still works", async () => {
    const common = await bob.post("/api/v1/me/password", body({ newPassword: "password1234" }));
    expect(common.status).toBe(400);
    expect(common.body.error).toBe("weak_password");
    expect(common.body.reasons).toContain("common");
    const personal = await bob.post("/api/v1/me/password", body({ newPassword: "setbob-is-my-name-1" }));
    expect(personal.body.reasons).toContain("contains_personal");
    const simple = await bob.post("/api/v1/me/password", body({ newPassword: "onlylowercase" }));
    expect(simple.body.reasons).toContain("too_simple");
    expect((await bob.post("/api/v1/me/password", body({ newPassword: "short" }))).status).toBe(400);
    await signIn("bob.verified@example.test");
  });

  it("success: 204, audited once, other sessions end, this one stays, the new password signs in", async () => {
    const other = await signIn("bob.verified@example.test");
    expect((await other.get("/api/v1/me")).status).toBe(200);
    const reply = await bob.post("/api/v1/me/password", body());
    expect(reply.status).toBe(204);
    expect((await other.get("/api/v1/me")).status).toBe(401);
    // The old token of the caller is replaced by a fresh session, delivered in this very response.
    const fresh = new Client(cookieFrom(reply.headers));
    expect(fresh.cookie).toContain("session_token");
    expect((await fresh.get("/api/v1/me")).status).toBe(200);
    bob = fresh;
    expect(await auditRows(bobId, "auth.password_change")).toHaveLength(1);
    await signIn("bob.verified@example.test", "a-Brand-new-passphrase-42");
    await expect(signIn("bob.verified@example.test", PASSWORD)).rejects.toThrow();
  });
});

describe("admin settings: registration mode", () => {
  it("a member gets 404 on GET and PATCH, and the mode does not change", async () => {
    expect((await alice.get("/api/v1/admin/settings")).status).toBe(404);
    const reply = await alice.patch("/api/v1/admin/settings", { registration: { mode: "open" } });
    expect(reply.status).toBe(404);
    expect(await mode()).toBe("invite_only");
    expect((await new Client().get("/api/v1/admin/settings")).status).toBe(401);
  });

  it("an admin reads it, changes it, it takes effect at once, and the change is audited", async () => {
    expect((await admin.get("/api/v1/admin/settings")).body).toEqual({ registration: { mode: "invite_only" } });
    expect((await admin.patch("/api/v1/admin/settings", { registration: { mode: "nonsense" } })).status).toBe(400);
    const reply = await admin.patch("/api/v1/admin/settings", { registration: { mode: "open" } });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ registration: { mode: "open" } });
    expect(await mode()).toBe("open");
    expect((await new Client().get("/api/v1/registration")).body).toEqual({ mode: "open" });
    const rows = await auditRows(adminId, "settings.registration");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.meta).toEqual({ from: "invite_only", to: "open" });
    await admin.patch("/api/v1/admin/settings", { registration: { mode: "invite_only" } });
  });
});

describe("POST /register and invites follow the mode", () => {
  const register = (over: Record<string, unknown> = {}, client = new Client()) => client.post("/api/v1/register", { name: "Walk In", email: `walkin${randomBytes(3).toString("hex")}@example.test`, password: "a-fine-passphrase-77", ...over });
  const setMode = async (m: string) => expect((await admin.patch("/api/v1/admin/settings", { registration: { mode: m } })).status).toBe(200);

  it("is 403 registration_closed while invite_only or closed, and creates nothing", async () => {
    for (const m of ["invite_only", "closed"]) {
      await setMode(m);
      const reply = await register({ email: "never@example.test" });
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual({ error: "registration_closed" });
    }
    expect((await q(`select 1 from "user" where email = 'never@example.test'`)).rowCount).toBe(0);
  });

  it("the generic better-auth sign-up stays shut even while registration is open", async () => {
    await setMode("open");
    const response = await fetch(`${process.env.API_TEST_BASE_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: process.env.API_TEST_BASE_URL!, "x-forwarded-for": "198.51.100.200" },
      body: JSON.stringify({ name: "Sneaky", email: "sneaky-open@example.test", password: "long-enough-password" }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect((await q(`select 1 from "user" where email = 'sneaky-open@example.test'`)).rowCount).toBe(0);
  });

  it("is 201 while open: a member, signed in, audited; weak and duplicate are refused", async () => {
    await setMode("open");
    const client = new Client();
    const email = `walkin-ok@example.test`;
    expect((await register({ email, password: "password1234" }, client)).body).toMatchObject({ error: "weak_password" });
    const reply = await register({ email: "Walkin-OK@Example.test" }, client);
    expect(reply.status).toBe(201);
    expect(reply.body.user).toMatchObject({ email, role: "member", username: null });
    const cookie = reply.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const me = await new Client(cookie).get("/api/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe("member");
    expect((await q(`select role from "user" where email = $1`, [email])).rows[0].role).toBe("member");
    expect((await q(`select 1 from audit_log where action = 'auth.register' and target like 'user:%' and meta->>'role' = 'member'`)).rowCount).toBeGreaterThan(0);
    const again = await register({ email });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: "email_taken" });
    expect((await register({ unknown: 1 })).status).toBe(400);
  });

  it("an invite cannot be accepted while closed, and works again afterwards", async () => {
    await setMode("invite_only");
    const invite = (await admin.post("/api/v1/admin/invites", {})).body.url as string;
    const token = invite.slice(invite.lastIndexOf("/") + 1);
    await setMode("closed");
    const refused = await new Client().post(`/api/v1/invites/${token}/accept`, { name: "Late", email: "late-invitee@example.test", password: PASSWORD });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: "registration_closed" });
    expect((await q(`select 1 from "user" where email = 'late-invitee@example.test'`)).rowCount).toBe(0);
    await setMode("invite_only");
    expect((await new Client().post(`/api/v1/invites/${token}/accept`, { name: "Late", email: "late-invitee@example.test", password: PASSWORD })).status).toBe(201);
  });

  it("the sign-in page offers 'Create account' only while open", async () => {
    const link = async () => (await (await fetch(`${process.env.API_TEST_BASE_URL}/login`, { headers: { "x-forwarded-for": "198.51.100.201" } })).text()).includes('href="/register"');
    await setMode("invite_only");
    expect(await link()).toBe(false);
    await setMode("open");
    expect(await link()).toBe(true);
    await setMode("invite_only");
  });
});

describe("the settings page", () => {
  const page = async (client: Client) => {
    const response = await fetch(`${process.env.API_TEST_BASE_URL}/settings`, { redirect: "manual", headers: { "x-forwarded-for": "198.51.100.202", Cookie: client.cookie } });
    return { status: response.status, html: await response.text() };
  };

  it("members do not get the Registration section, admins do; /account redirects", async () => {
    const asMember = await page(alice);
    expect(asMember.status).toBe(200);
    expect(asMember.html).not.toContain("settings-registration");
    const asAdmin = await page(admin);
    expect(asAdmin.html).toContain("settings-registration");
    const old = await fetch(`${process.env.API_TEST_BASE_URL}/account`, { redirect: "manual", headers: { "x-forwarded-for": "198.51.100.203", Cookie: alice.cookie } });
    expect(old.status).toBeGreaterThanOrEqual(300);
    expect(old.headers.get("location")).toContain("/settings");
  });
});
