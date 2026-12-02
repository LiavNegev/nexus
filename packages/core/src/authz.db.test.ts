import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listInstances, ownInstance, readableInstanceIds, resolveAccess, resolveAnyAccess, satisfies } from "./authz";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("authorization (real database)", () => {
  let t: TestDatabase;
  const owner = "user-owner";
  const alice = "user-alice"; // gets edit on shopping, view on calendar
  const bob = "user-bob"; // gets view on smartHome only
  const mallory = "user-mallory"; // gets nothing
  let shoppingId: string;
  let calendarId: string;
  let smartHomeId: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of [owner, alice, bob, mallory]) {
      await t.db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
    }
    shoppingId = (await ownInstance(t.db, owner, "shopping")).instanceId;
    calendarId = (await ownInstance(t.db, owner, "calendar")).instanceId;
    smartHomeId = (await ownInstance(t.db, owner, "smartHome")).instanceId;
    await t.db.insert(schema.shares).values([
      { instanceId: shoppingId, granteeId: alice, permission: "edit" },
      { instanceId: calendarId, granteeId: alice, permission: "view" },
      { instanceId: smartHomeId, granteeId: bob, permission: "view" },
    ]);
  }, 60_000);

  afterAll(async () => {
    await t?.drop();
  });

  it("ranks permissions", () => {
    expect(satisfies("owner", "owner")).toBe(true);
    expect(satisfies("edit", "view")).toBe(true);
    expect(satisfies("edit", "owner")).toBe(false);
    expect(satisfies("view", "edit")).toBe(false);
  });

  it("gives everyone their own instance as owner, with their own id as data owner", async () => {
    const own = await resolveAccess(t.db, mallory, "shopping", undefined, "owner");
    expect(own).toMatchObject({ ownerId: mallory, access: "owner" });
    expect(own!.instanceId).not.toBe(shoppingId);
  });

  it("lets the owner do everything on their instance", async () => {
    expect(await resolveAccess(t.db, owner, "shopping", shoppingId, "owner")).toMatchObject({ ownerId: owner, access: "owner" });
  });

  it("edit share: read and write, but no owner actions", async () => {
    expect(await resolveAccess(t.db, alice, "shopping", shoppingId, "view")).toMatchObject({ ownerId: owner, access: "edit" });
    expect(await resolveAccess(t.db, alice, "shopping", shoppingId, "edit")).toMatchObject({ ownerId: owner });
    expect(await resolveAccess(t.db, alice, "shopping", shoppingId, "owner")).toBeNull();
  });

  it("view share: read only", async () => {
    expect(await resolveAccess(t.db, alice, "calendar", calendarId, "view")).toMatchObject({ ownerId: owner, access: "view" });
    expect(await resolveAccess(t.db, alice, "calendar", calendarId, "edit")).toBeNull();
  });

  it("shares are independent: alice has no smart home, bob has no shopping or calendar", async () => {
    expect(await resolveAccess(t.db, alice, "smartHome", smartHomeId, "view")).toBeNull();
    expect(await resolveAccess(t.db, bob, "shopping", shoppingId, "view")).toBeNull();
    expect(await resolveAccess(t.db, bob, "calendar", calendarId, "view")).toBeNull();
    expect(await resolveAccess(t.db, bob, "smartHome", smartHomeId, "view")).toMatchObject({ ownerId: owner });
  });

  it("denies a user with no share at all", async () => {
    for (const [module, id] of [["shopping", shoppingId], ["calendar", calendarId], ["smartHome", smartHomeId]] as const) {
      expect(await resolveAccess(t.db, mallory, module, id, "view")).toBeNull();
    }
  });

  it("refuses an instance id used under the wrong module (no cross-module confusion)", async () => {
    expect(await resolveAccess(t.db, alice, "calendar", shoppingId, "view")).toBeNull();
    expect(await resolveAccess(t.db, owner, "finance", shoppingId, "view")).toBeNull();
  });

  it("returns null for unknown or malformed ids", async () => {
    expect(await resolveAccess(t.db, owner, "shopping", "00000000-0000-4000-8000-000000000000", "view")).toBeNull();
    expect(await resolveAccess(t.db, owner, "shopping", "not-a-uuid'; drop table shares;--", "view")).toBeNull();
  });

  it("resolveAnyAccess finds the module from the id", async () => {
    expect(await resolveAnyAccess(t.db, bob, smartHomeId, "view")).toMatchObject({ module: "smartHome", ownerId: owner });
    expect(await resolveAnyAccess(t.db, mallory, smartHomeId, "view")).toBeNull();
  });

  it("lists own and shared instances", async () => {
    const list = await listInstances(t.db, alice);
    expect(list.own).toHaveLength(7);
    expect(list.own.every((i) => i.owner.id === alice && i.permission === "owner")).toBe(true);
    expect(list.shared.map((i) => [i.module, i.permission])).toEqual([
      ["shopping", "edit"],
      ["calendar", "view"],
    ]);
  });

  it("revoking a share removes access immediately", async () => {
    const [extra] = await t.db.insert(schema.shares).values({ instanceId: smartHomeId, granteeId: mallory, permission: "edit" }).returning();
    expect(await resolveAccess(t.db, mallory, "smartHome", smartHomeId, "edit")).not.toBeNull();
    const { eq } = await import("drizzle-orm");
    await t.db.delete(schema.shares).where(eq(schema.shares.id, extra!.id));
    expect(await resolveAccess(t.db, mallory, "smartHome", smartHomeId, "view")).toBeNull();
  });

  it("filters a batch of ids to the readable ones", async () => {
    const readable = await readableInstanceIds(t.db, bob, [shoppingId, smartHomeId, "garbage"]);
    expect([...readable]).toEqual([smartHomeId]);
  });
});
