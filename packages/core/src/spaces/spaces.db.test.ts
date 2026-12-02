import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownInstance } from "../authz";
import type { LayoutBlock } from "./layout";
import { createSpace, deleteSpace, getSpace, listSpaces, listVersions, saveSpace } from "./store";
import { loadWidgetData, loadWidgetsData } from "./widgets";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("custom spaces (real database)", () => {
  let t: TestDatabase;
  const owner = { id: "sp-owner", role: "member" as const };
  const viewer = { id: "sp-viewer", role: "member" as const };
  const editor = { id: "sp-editor", role: "member" as const };
  const stranger = { id: "sp-stranger", role: "member" as const };
  const admin = { id: "sp-admin", role: "admin" as const };
  let shopping: string;
  let calendar: string;
  let nutrition: string;
  let ownShopping: string;

  const layoutWith = (...blocks: LayoutBlock[]) => ({ schemaVersion: 1, columns: 12, blocks });
  const shop = (id: string, instanceId: string, y = 0): LayoutBlock => ({ id, type: "shopping.list", grid: { x: 0, y, w: 6, h: 3 }, source: { instanceId } });

  beforeAll(async () => {
    t = await createTestDatabase();
    for (const u of [owner, viewer, editor, stranger, admin]) await t.db.insert(schema.user).values({ id: u.id, name: u.id, email: `${u.id}@example.test` });
    shopping = (await ownInstance(t.db, owner.id, "shopping")).instanceId;
    calendar = (await ownInstance(t.db, owner.id, "calendar")).instanceId;
    nutrition = (await ownInstance(t.db, owner.id, "nutrition")).instanceId;
    ownShopping = (await ownInstance(t.db, stranger.id, "shopping")).instanceId;
    await t.db.insert(schema.shares).values({ instanceId: shopping, granteeId: viewer.id, permission: "view" });
    await t.db.insert(schema.shares).values({ instanceId: shopping, granteeId: editor.id, permission: "edit" });
    await t.db.insert(schema.shoppingItems).values({ userId: owner.id, name: "milk", state: "needed" });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
  });

  describe("store", () => {
    it("creates with the default layout, saves versions, restores, and lists", async () => {
      const created = await createSpace(t.db, owner, { name: "Home" });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const id = created.space.id;
      expect(created.space).toMatchObject({ version: 1, currentVersion: 1, layout: { schemaVersion: 1, columns: 12, blocks: [] } });

      const saved = await saveSpace(t.db, owner, id, { baseVersion: 1, layout: layoutWith(shop("a", shopping)) });
      expect(saved.ok && saved.space.currentVersion).toBe(2);

      // Restoring v1 = saving its layout again as a new version.
      const v1 = await getSpace(t.db, owner.id, id, 1);
      expect(v1?.layout.blocks).toHaveLength(0);
      const restored = await saveSpace(t.db, owner, id, { baseVersion: 2, layout: v1!.layout });
      expect(restored.ok && restored.space.currentVersion).toBe(3);

      expect((await listVersions(t.db, owner.id, id))?.map((v) => v.version)).toEqual([3, 2, 1]);
      expect((await getSpace(t.db, owner.id, id, 2))?.layout.blocks).toHaveLength(1);
      expect((await listSpaces(t.db, owner.id)).map((s) => s.id)).toContain(id);
    });

    it("rejects a stale baseVersion with version_conflict and writes nothing", async () => {
      const created = await createSpace(t.db, owner, { name: "Conflict" });
      if (!created.ok) throw new Error("create failed");
      const id = created.space.id;
      expect((await saveSpace(t.db, owner, id, { baseVersion: 1, layout: layoutWith(shop("a", shopping)) })).ok).toBe(true);
      const stale = await saveSpace(t.db, owner, id, { baseVersion: 1, layout: layoutWith(shop("b", shopping)) });
      expect(stale).toEqual({ ok: false, error: "version_conflict" });
      expect((await listVersions(t.db, owner.id, id))?.length).toBe(2);
    });

    it("only one of two concurrent saves wins", async () => {
      const created = await createSpace(t.db, owner, { name: "Race" });
      if (!created.ok) throw new Error("create failed");
      const id = created.space.id;
      const results = await Promise.all([
        saveSpace(t.db, owner, id, { baseVersion: 1, layout: layoutWith(shop("a", shopping)) }),
        saveSpace(t.db, owner, id, { baseVersion: 1, layout: layoutWith(shop("b", shopping)) }),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok && r.error === "version_conflict")).toHaveLength(1);
    });

    it("renames without a new version when the layout is unchanged", async () => {
      const created = await createSpace(t.db, owner, { name: "Old" });
      if (!created.ok) throw new Error("create failed");
      const renamed = await saveSpace(t.db, owner, created.space.id, { baseVersion: 1, layout: created.space.layout, name: "New", sortOrder: 7 });
      expect(renamed.ok && renamed.space).toMatchObject({ name: "New", sortOrder: 7, currentVersion: 1 });
    });

    it("rejects invalid layouts and member-placed server.stats", async () => {
      const bad = await createSpace(t.db, owner, { name: "Bad", layout: { schemaVersion: 1, columns: 12, blocks: [{ id: "x", type: "nope", grid: { x: 0, y: 0, w: 1, h: 1 } }] } });
      expect(bad).toMatchObject({ ok: false, error: "invalid_layout" });
      const stats = layoutWith({ id: "s", type: "server.stats", grid: { x: 0, y: 0, w: 4, h: 2 } });
      expect(await createSpace(t.db, owner, { name: "S", layout: stats })).toMatchObject({ ok: false, error: "invalid_layout" });
      expect((await createSpace(t.db, admin, { name: "S", layout: stats })).ok).toBe(true);
    });

    it("rejects a source the caller cannot read or of the wrong module (invalid_source)", async () => {
      const created = await createSpace(t.db, stranger, { name: "Mine" });
      if (!created.ok) throw new Error("create failed");
      const id = created.space.id;
      // The stranger has no share on the owner's shopping instance.
      expect(await saveSpace(t.db, stranger, id, { baseVersion: 1, layout: layoutWith(shop("a", shopping)) })).toMatchObject({ ok: false, error: "invalid_source" });
      // Their own calendar instance is readable, but not a shopping list.
      const ownCalendar = (await ownInstance(t.db, stranger.id, "calendar")).instanceId;
      expect(await saveSpace(t.db, stranger, id, { baseVersion: 1, layout: layoutWith(shop("a", ownCalendar)) })).toMatchObject({ ok: false, error: "invalid_source" });
      // A made-up instance id.
      expect(await saveSpace(t.db, stranger, id, { baseVersion: 1, layout: layoutWith(shop("a", "00000000-0000-4000-8000-000000000000")) })).toMatchObject({ ok: false, error: "invalid_source" });
      // Their own shopping instance is fine.
      expect((await saveSpace(t.db, stranger, id, { baseVersion: 1, layout: layoutWith(shop("a", ownShopping)) })).ok).toBe(true);
    });

    it("keeps spaces private to the owner", async () => {
      const created = await createSpace(t.db, owner, { name: "Private" });
      if (!created.ok) throw new Error("create failed");
      const id = created.space.id;
      expect(await getSpace(t.db, stranger.id, id)).toBeNull();
      expect(await listVersions(t.db, stranger.id, id)).toBeNull();
      expect(await saveSpace(t.db, stranger, id, { baseVersion: 1, layout: created.space.layout })).toEqual({ ok: false, error: "not_found" });
      expect(await deleteSpace(t.db, stranger.id, id)).toBe(false);
      expect(await getSpace(t.db, owner.id, "not-a-uuid")).toBeNull();
      expect(await deleteSpace(t.db, owner.id, id)).toBe(true);
      expect(await getSpace(t.db, owner.id, id)).toBeNull();
    });
  });

  describe("widget data", () => {
    it("loads an owned block with owner permission", async () => {
      const data = await loadWidgetData(t.db, owner, shop("a", shopping));
      expect(data).toMatchObject({ type: "shopping.list", permission: "owner" });
      expect((data.data as { items: { name: string }[] }).items.map((i) => i.name)).toContain("milk");
    });

    it("reports the share permission for shared blocks", async () => {
      expect(await loadWidgetData(t.db, viewer, shop("a", shopping))).toMatchObject({ permission: "view" });
      expect(await loadWidgetData(t.db, editor, shop("a", shopping))).toMatchObject({ permission: "edit" });
    });

    it("answers not_found for no access, a made-up instance, and a module mismatch", async () => {
      expect(await loadWidgetData(t.db, stranger, shop("a", shopping))).toEqual({ type: "shopping.list", error: "not_found" });
      expect(await loadWidgetData(t.db, owner, shop("a", "00000000-0000-4000-8000-000000000000"))).toMatchObject({ error: "not_found" });
      // A calendar instance used by a shopping block.
      expect(await loadWidgetData(t.db, owner, shop("a", calendar))).toMatchObject({ error: "not_found" });
      expect(await loadWidgetData(t.db, owner, { id: "n", type: "nutrition.today", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId: shopping } })).toMatchObject({ error: "not_found" });
    });

    it("stops serving data once a share is revoked", async () => {
      const [temp] = await t.db.insert(schema.shares).values({ instanceId: nutrition, granteeId: viewer.id, permission: "view" }).returning({ id: schema.shares.id });
      const block: LayoutBlock = { id: "n", type: "nutrition.today", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId: nutrition } };
      const before = await loadWidgetData(t.db, viewer, block);
      expect(before).toMatchObject({ permission: "view", data: { totals: { calories: 0 }, goals: null } });
      await t.db.delete(schema.shares).where(eq(schema.shares.id, temp!.id));
      expect(await loadWidgetData(t.db, viewer, block)).toEqual({ type: "nutrition.today", error: "not_found" });
    });

    it("covers heading, unsupported, tasks, admin-only server stats, and unconfigured modules", async () => {
      expect(await loadWidgetData(t.db, owner, { id: "h", type: "heading", grid: { x: 0, y: 0, w: 4, h: 1 }, config: { text: "x" } })).toEqual({ type: "heading", data: {} });
      expect(await loadWidgetData(t.db, owner, { id: "u", type: "weather", grid: { x: 0, y: 0, w: 1, h: 1 } })).toEqual({ type: "weather", error: "unsupported" });
      const tasks = (await ownInstance(t.db, owner.id, "tasks")).instanceId;
      expect(await loadWidgetData(t.db, owner, { id: "t", type: "tasks.list", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId: tasks } })).toEqual({ type: "tasks.list", error: "unavailable" });
      const stats: LayoutBlock = { id: "s", type: "server.stats", grid: { x: 0, y: 0, w: 4, h: 2 } };
      expect(await loadWidgetData(t.db, owner, stats)).toEqual({ type: "server.stats", error: "not_found" });
      expect(await loadWidgetData(t.db, admin, stats)).toMatchObject({ type: "server.stats", data: { cpuPct: null, disks: [] } });
      const printer = (await ownInstance(t.db, owner.id, "printer")).instanceId;
      expect(await loadWidgetData(t.db, owner, { id: "p", type: "printer.status", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId: printer } })).toMatchObject({ permission: "owner", data: { configured: false } });
      const finance = (await ownInstance(t.db, owner.id, "finance")).instanceId;
      expect(await loadWidgetData(t.db, owner, { id: "f", type: "finance.summary", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId: finance } })).toMatchObject({ data: { balances: [], month: { cardSpending: 0 } } });
    });

    it("one failing block does not fail the batch", async () => {
      const blocks: LayoutBlock[] = [shop("ok", shopping), shop("denied", ownShopping, 3), { id: "w", type: "weather", grid: { x: 0, y: 6, w: 1, h: 1 } }];
      const result = await loadWidgetsData(t.db, owner, blocks, 2);
      expect(result.ok).toMatchObject({ permission: "owner" });
      expect(result.denied).toMatchObject({ error: "not_found" });
      expect(result.w).toMatchObject({ error: "unsupported" });
    });
  });
});
