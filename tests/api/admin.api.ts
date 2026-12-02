import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, Client, connect, cookieFrom, PASSWORD, seedUser, signIn } from "./helpers";

const db = connect();
let root: Client;
let rootId: string;

const q = (text: string, params: unknown[] = []) => db.pool.query(text, params);
const tokenOf = (url: string) => url.slice(url.lastIndexOf("/") + 1);

beforeAll(async () => {
  // Earlier files left an admin behind: make this file's Root the only one.
  await q(`update "user" set role = 'member'`);
  const user = await seedUser(db.db, "Root", "admin");
  rootId = user.id;
  root = await signIn(user.email);
}, 60_000);

afterAll(async () => {
  await db.pool.end();
});

async function createInvite(body: Record<string, unknown> = {}) {
  const reply = await root.post("/api/v1/admin/invites", body);
  expect(reply.status).toBe(201);
  return { ...reply.body, token: tokenOf(reply.body.url) } as { id: string; url: string; token: string; email: string | null; role: string };
}

const accept = (token: string, body: Record<string, unknown>, client = new Client()) => client.post(`/api/v1/invites/${token}/accept`, body);

describe("registration is invite-only (ADR-004)", () => {
  it("/api/auth/sign-up/email is refused once a user exists, and nothing is created", async () => {
    const response = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE_URL },
      body: JSON.stringify({ name: "Sneaky", email: "sneaky@example.test", password: "long-enough-password" }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect((await q(`select 1 from "user" where email = 'sneaky@example.test'`)).rowCount).toBe(0);
  });

  it("an invite creates an account once, signs the user in, and the link then stops working", async () => {
    const invite = await createInvite();
    expect(invite.url.startsWith(`${BASE_URL}/invite/`)).toBe(true);
    expect(Buffer.from(invite.token, "base64url")).toHaveLength(32);

    const check = await new Client().get(`/api/v1/invites/${invite.token}`);
    expect(check.status).toBe(200);
    expect(check.body).toMatchObject({ valid: true, email: null });

    expect((await accept(invite.token, { name: "Newbie", email: "newbie@example.test", password: "short" })).status).toBe(400);
    expect((await accept(invite.token, { name: "Newbie", email: "not-an-email", password: PASSWORD })).status).toBe(400);

    const reply = await accept(invite.token, { name: "Newbie", email: "Newbie@Example.test", password: PASSWORD });
    expect(reply.status).toBe(201);
    expect(reply.body.user).toMatchObject({ name: "Newbie", email: "newbie@example.test", role: "member" });
    const cookie = cookieFrom(reply.headers);
    expect(cookie).toContain("session_token");

    const me = await new Client(cookie).get("/api/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("newbie@example.test");
    expect(((await new Client(cookie).get("/api/v1/instances")).body.own as unknown[]).length).toBe(7);
    // The password also works for a normal sign-in.
    await signIn("newbie@example.test");

    expect((await accept(invite.token, { name: "Again", email: "again@example.test", password: PASSWORD })).status).toBe(404);
    expect((await new Client().get(`/api/v1/invites/${invite.token}`)).status).toBe(404);
  });

  it("two simultaneous accepts: one 201, the rest 404", async () => {
    const invite = await createInvite();
    const replies = await Promise.all(
      ["race1", "race2", "race3"].map((n) => accept(invite.token, { name: n, email: `${n}@example.test`, password: PASSWORD })),
    );
    expect(replies.map((r) => r.status).sort()).toEqual([201, 404, 404]);
  });

  it("an e-mail restricted invite rejects other e-mails, and the right one still works afterwards", async () => {
    const invite = await createInvite({ email: "chosen@example.test", role: "admin" });
    expect((await new Client().get(`/api/v1/invites/${invite.token}`)).body.email).toBe("chosen@example.test");
    const wrong = await accept(invite.token, { name: "Other", email: "other@example.test", password: PASSWORD });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toBe("email_mismatch");
    const right = await accept(invite.token, { name: "Chosen", email: "chosen@example.test", password: PASSWORD });
    expect(right.status).toBe(201);
    expect(right.body.user.role).toBe("admin");
  });

  it("an e-mail that is already registered is 409 and does not burn the invite", async () => {
    const invite = await createInvite();
    expect((await accept(invite.token, { name: "Dup", email: "newbie@example.test", password: PASSWORD })).status).toBe(409);
    expect((await accept(invite.token, { name: "Dup", email: "dup-free@example.test", password: PASSWORD })).status).toBe(201);
  });

  it("an expired invite is 404", async () => {
    const invite = await createInvite({ expiresInDays: 1 });
    await q(`update invites set expires_at = now() - interval '1 minute' where id = $1`, [invite.id]);
    expect((await new Client().get(`/api/v1/invites/${invite.token}`)).status).toBe(404);
    expect((await accept(invite.token, { name: "Late", email: "late@example.test", password: PASSWORD })).status).toBe(404);
  });

  it("a revoked invite is 404; garbage tokens are 404", async () => {
    const invite = await createInvite();
    expect((await root.delete(`/api/v1/admin/invites/${invite.id}`)).status).toBe(204);
    expect((await new Client().get(`/api/v1/invites/${invite.token}`)).status).toBe(404);
    expect((await root.delete(`/api/v1/admin/invites/${invite.id}`)).status).toBe(404);
    expect((await new Client().get("/api/v1/invites/short")).status).toBe(404);
    expect((await new Client().get(`/api/v1/invites/${"x".repeat(43)}`)).status).toBe(404);
  });

  it("only the SHA-256 of the token is stored, and the list never shows a link", async () => {
    const invite = await createInvite();
    const rows = (await q(`select token_hash from invites where id = $1`, [invite.id])).rows as { token_hash: string }[];
    expect(rows[0]!.token_hash).toBe(createHash("sha256").update(invite.token).digest("hex"));
    const list = await root.get("/api/v1/admin/invites");
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(invite.token);
  });

  it("the public invite page renders for a good link and says so for a bad one", async () => {
    const invite = await createInvite();
    const good = await fetch(`${BASE_URL}/invite/${invite.token}`);
    expect(good.status).toBe(200);
    expect(await good.text()).toContain('name="password"');
    const bad = await fetch(`${BASE_URL}/invite/${"y".repeat(43)}`);
    expect(bad.status).toBe(200);
    expect(await bad.text()).not.toContain('name="password"');
  });
});

describe("admin: users", () => {
  it("the last admin cannot be demoted", async () => {
    // The restricted-invite test above made an admin: leave Root as the only one.
    await q(`update "user" set role = 'member' where id <> $1`, [rootId]);
    const reply = await root.patch(`/api/v1/admin/users/${rootId}`, { role: "member" });
    expect(reply.status).toBe(400);
    expect(reply.body.error).toBe("last_admin");
    expect((await root.get("/api/v1/admin/users")).body.users.find((u: { id: string }) => u.id === rootId).role).toBe("admin");
  });

  it("role changes work, and a second admin lets the first step down", async () => {
    const second = await seedUser(db.db, "Second");
    expect((await root.patch(`/api/v1/admin/users/${second.id}`, { role: "admin" })).body.role).toBe("admin");
    expect((await root.patch(`/api/v1/admin/users/${rootId}`, { role: "member" })).status).toBe(200);
    // Now Second is the only admin and Root a member: Root is locked out of admin routes.
    expect((await root.get("/api/v1/admin/users")).status).toBe(404);
    const boss = await signIn(second.email);
    expect((await boss.patch(`/api/v1/admin/users/${rootId}`, { role: "admin" })).status).toBe(200);
    expect((await boss.patch(`/api/v1/admin/users/${second.id}`, { role: "member" })).status).toBe(200);
    expect((await root.patch("/api/v1/admin/users/ghost", { role: "member" })).status).toBe(404);
    expect((await root.patch(`/api/v1/admin/users/${second.id}`, { role: "superuser" })).status).toBe(400);
  });

  it("deleting a user needs the admin's password; not self, not the last admin", async () => {
    const victim = await seedUser(db.db, "Victim");
    const path = `/api/v1/admin/users/${victim.id}`;
    expect((await root.delete(path, {})).status).toBe(400);
    expect((await root.delete(path, { password: "wrong-password-here" })).status).toBe(403);
    expect((await q(`select 1 from "user" where id = $1`, [victim.id])).rowCount).toBe(1);

    expect((await root.delete(`/api/v1/admin/users/${rootId}`, { password: PASSWORD })).status).toBe(400);
    expect((await root.delete(path, { password: PASSWORD })).status).toBe(204);
    expect((await q(`select 1 from "user" where id = $1`, [victim.id])).rowCount).toBe(0);
    await expect(signIn(victim.email)).rejects.toThrow();
    expect((await root.delete(path, { password: PASSWORD })).status).toBe(404);
  });
});

describe("admin: audit log", () => {
  it("records the sensitive actions, without secrets, newest first, with paging", async () => {
    const reply = await root.get("/api/v1/admin/audit?limit=200");
    expect(reply.status).toBe(200);
    const entries = reply.body.entries as { id: number; action: string; actor: { id: string } | null; meta: Record<string, unknown> }[];
    const actions = new Set(entries.map((e) => e.action));
    for (const action of ["invite.create", "invite.accept", "invite.revoke", "user.role_change", "user.delete"]) expect(actions.has(action), action).toBe(true);
    expect(entries.find((e) => e.action === "invite.create")!.actor!.id).toBe(rootId);
    expect(JSON.stringify(entries)).not.toMatch(/\/invite\/[A-Za-z0-9_-]{43}/);
    expect(entries.map((e) => e.id)).toEqual([...entries.map((e) => e.id)].sort((a, b) => b - a));

    const first = (await root.get("/api/v1/admin/audit?limit=3")).body.entries as { id: number }[];
    expect(first).toHaveLength(3);
    const next = (await root.get(`/api/v1/admin/audit?limit=3&before=${first[2]!.id}`)).body.entries as { id: number }[];
    expect(next.every((e) => e.id < first[2]!.id)).toBe(true);
    expect((await root.get("/api/v1/admin/audit?limit=0")).status).toBe(400);
  });

  it("records shares, renames and leaving", async () => {
    const owner = await seedUser(db.db, "Sharer");
    const friend = await seedUser(db.db, "Friend");
    const [ownerClient, friendClient] = await Promise.all([signIn(owner.email), signIn(friend.email)]);
    const shopping = (await ownerClient.get("/api/v1/instances")).body.own.find((i: { module: string }) => i.module === "shopping").id;
    const share = (await ownerClient.post(`/api/v1/instances/${shopping}/shares`, { granteeId: friend.id, permission: "view" })).body;
    await ownerClient.post(`/api/v1/instances/${shopping}/shares`, { granteeId: friend.id, permission: "edit" });
    await ownerClient.patch(`/api/v1/instances/${shopping}`, { name: "Renamed" });
    await friendClient.delete(`/api/v1/instances/${shopping}/shares/${share.id}`);
    const actions = (await root.get("/api/v1/admin/audit?limit=20")).body.entries.map((e: { action: string }) => e.action);
    for (const action of ["share.create", "share.update", "share.delete", "instance.rename"]) expect(actions, action).toContain(action);
  });
});
