import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit, recordAudit } from "./audit";
import { acceptInvite, checkInvite, createInvite, listInvites, revokeInvite } from "./invites";
import { createShare, deleteShare, listDirectory, listShares, updateShare } from "./sharing";
import { deleteUser, setRole } from "./users";
import { ownInstance } from "./authz";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("invites, sharing, users, audit (real database)", () => {
  let t: TestDatabase;
  const admin = "u-admin";
  const bob = "u-bob";
  const carol = "u-carol";

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.db.insert(schema.user).values([
      { id: admin, name: "Admin", email: "admin@example.test", role: "admin" },
      { id: bob, name: "Bob", email: "bob@example.test" },
      { id: carol, name: "Carol", email: "carol@example.test" },
    ]);
  }, 60_000);

  afterAll(async () => {
    await t?.drop();
  });

  it("an invite works once, then looks like it never existed", async () => {
    const { token } = await createInvite(t.db, { createdBy: admin });
    expect(await checkInvite(t.db, token)).not.toBeNull();
    const first = await acceptInvite(t.db, { token, name: "Dan", email: "Dan@Example.test", passwordHash: "hash" });
    expect(first.ok).toBe(true);
    const [dan] = await t.db.select().from(schema.user).where(eq(schema.user.email, "dan@example.test"));
    expect(dan?.role).toBe("member");
    expect(await checkInvite(t.db, token)).toBeNull();
    expect(await acceptInvite(t.db, { token, name: "Eve", email: "eve@example.test", passwordHash: "hash" })).toEqual({ ok: false, error: "not_found" });
  });

  it("two simultaneous accepts: exactly one wins", async () => {
    const { token } = await createInvite(t.db, { createdBy: admin });
    const results = await Promise.all(
      ["r1", "r2", "r3"].map((n) => acceptInvite(t.db, { token, name: n, email: `${n}@example.test`, passwordHash: "hash" })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("an e-mail restricted invite refuses other e-mails and is not burned by the attempt", async () => {
    const { token } = await createInvite(t.db, { createdBy: admin, email: "only@example.test", role: "admin" });
    expect(await acceptInvite(t.db, { token, name: "X", email: "other@example.test", passwordHash: "h" })).toEqual({ ok: false, error: "email_mismatch" });
    const ok = await acceptInvite(t.db, { token, name: "Only", email: "ONLY@example.test", passwordHash: "h" });
    expect(ok).toMatchObject({ ok: true, role: "admin" });
  });

  it("an expired or revoked invite is not found; an existing e-mail does not burn the invite", async () => {
    const old = await createInvite(t.db, { createdBy: admin, now: new Date(Date.now() - 10 * 86_400_000) });
    expect(await checkInvite(t.db, old.token)).toBeNull();
    expect(await acceptInvite(t.db, { token: old.token, name: "X", email: "x@example.test", passwordHash: "h" })).toEqual({ ok: false, error: "not_found" });

    const revoked = await createInvite(t.db, { createdBy: admin });
    expect(await revokeInvite(t.db, revoked.invite.id)).toBe(true);
    expect(await checkInvite(t.db, revoked.token)).toBeNull();
    expect(await revokeInvite(t.db, "not-a-uuid")).toBe(false);

    const taken = await createInvite(t.db, { createdBy: admin });
    expect(await acceptInvite(t.db, { token: taken.token, name: "B", email: "bob@example.test", passwordHash: "h" })).toEqual({ ok: false, error: "email_taken" });
    expect(await checkInvite(t.db, taken.token)).not.toBeNull();
  });

  it("stores only the hash and lists who used an invite", async () => {
    const created = await createInvite(t.db, { createdBy: admin });
    const rows = await t.db.select().from(schema.invites).where(eq(schema.invites.id, created.invite.id));
    expect(rows[0]?.tokenHash).not.toBe(created.token);
    expect(JSON.stringify(await listInvites(t.db))).not.toContain(created.token);
  });

  it("shares: upsert, update, no self-share, unknown user, leave, revoke", async () => {
    const instance = (await ownInstance(t.db, bob, "shopping")).instanceId;
    expect(await createShare(t.db, { instanceId: instance, ownerId: bob, granteeId: bob, permission: "view" })).toEqual({ ok: false, error: "self" });
    expect(await createShare(t.db, { instanceId: instance, ownerId: bob, granteeId: "nobody", permission: "view" })).toEqual({ ok: false, error: "unknown_user" });

    const created = await createShare(t.db, { instanceId: instance, ownerId: bob, granteeId: carol, permission: "view" });
    expect(created).toMatchObject({ ok: true, replaced: false });
    const again = await createShare(t.db, { instanceId: instance, ownerId: bob, granteeId: carol, permission: "edit" });
    expect(again).toMatchObject({ ok: true, replaced: true });
    expect(await listShares(t.db, instance)).toHaveLength(1);
    const shareId = (again as { share: { id: string } }).share.id;
    expect((await updateShare(t.db, instance, shareId, "view"))?.permission).toBe("view");
    expect(await updateShare(t.db, instance, "11111111-1111-4111-8111-111111111111", "view")).toBeNull();

    // A stranger can neither revoke nor leave someone else's share.
    expect(await deleteShare(t.db, admin, instance, shareId)).toBeNull();
    expect(await deleteShare(t.db, carol, instance, shareId)).toMatchObject({ granteeId: carol });
    expect(await listShares(t.db, instance)).toHaveLength(0);
  });

  it("the directory lists other users with id, name and e-mail only", async () => {
    const list = await listDirectory(t.db, bob);
    expect(list.map((u) => u.id)).not.toContain(bob);
    expect(Object.keys(list[0]!).sort()).toEqual(["email", "id", "name"]);
  });

  it("the last admin cannot be demoted or deleted", async () => {
    // An earlier test created a second admin through an invite; make `admin` the only one.
    await t.db.update(schema.user).set({ role: "member" }).where(ne(schema.user.id, admin));
    expect(await setRole(t.db, admin, "member")).toEqual({ ok: false, error: "last_admin" });
    expect(await deleteUser(t.db, bob, admin)).toEqual({ ok: false, error: "last_admin" });
    expect(await deleteUser(t.db, admin, admin)).toEqual({ ok: false, error: "self" });
    expect(await setRole(t.db, bob, "admin")).toMatchObject({ ok: true });
    expect(await setRole(t.db, admin, "member")).toMatchObject({ ok: true });
    expect(await setRole(t.db, "ghost", "member")).toEqual({ ok: false, error: "not_found" });
    expect(await deleteUser(t.db, bob, carol)).toMatchObject({ ok: true });
  });

  it("audit entries are listed newest first with paging", async () => {
    for (let i = 0; i < 3; i++) await recordAudit(t.db, { actorId: bob, action: "share.create", target: `instance:${i}`, meta: { n: i }, ip: "203.0.113.1" });
    const page = await listAudit(t.db, { limit: 2 });
    expect(page).toHaveLength(2);
    expect(page[0]!.id).toBeGreaterThan(page[1]!.id);
    expect(page[0]!.actor?.name).toBe("Bob");
    const next = await listAudit(t.db, { before: page[1]!.id, limit: 2 });
    expect(next.every((e) => e.id < page[1]!.id)).toBe(true);
  });
});
