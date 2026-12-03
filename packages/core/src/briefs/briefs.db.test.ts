import { randomBytes } from "node:crypto";
import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureInstances, ownInstance } from "../authz";
import { completeAuthorization, saveOAuthClient } from "../calendar-store";
import { israelDay } from "../finance";
import { validateLayout } from "../spaces/layout";
import { loadWidgetData } from "../spaces/widgets";
import { addToList } from "../shopping-store";
import { createTask, createTaskList } from "../tasks-store";
import { startFakeGoogle, type FakeGoogle } from "../testing/fake-google";
import { getBrief, listBriefTiles } from "./index";

// Needs Postgres (TEST_DATABASE_URL); skipped otherwise. Google is a fake over HTTP.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("briefs (real database)", () => {
  let t: TestDatabase;
  let fake: FakeGoogle;
  const saved = { ...process.env };
  const admin = { id: "b-admin", role: "admin" as const };
  const owner = { id: "b-owner", role: "member" as const };
  const alice = { id: "b-alice", role: "member" as const }; // shopping shared (view)
  const mallory = { id: "b-mallory", role: "member" as const }; // nothing shared
  let ownerShopping = "";
  let ownerCalendar = "";

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    fake = await startFakeGoogle();
    process.env.GOOGLE_API_BASE_URL = fake.url;
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${fake.url}/token`;
    process.env.GOOGLE_OAUTH_REVOKE_URL = `${fake.url}/revoke`;
    t = await createTestDatabase();
    for (const u of [admin, owner, alice, mallory]) {
      await t.db.insert(schema.user).values({ id: u.id, name: u.id.replace("b-", "").toUpperCase(), email: `${u.id}@example.test`, role: u.role });
      await ensureInstances(t.db, u.id);
    }
    ownerShopping = (await ownInstance(t.db, owner.id, "shopping")).instanceId;
    ownerCalendar = (await ownInstance(t.db, owner.id, "calendar")).instanceId;
    await t.db.insert(schema.shares).values({ instanceId: ownerShopping, granteeId: alice.id, permission: "view" });
    for (const name of ["Milk", "Eggs", "Bread", "Rice", "Tea"]) await addToList(t.db, owner.id, { name });
  }, 60_000);

  afterAll(async () => {
    process.env = saved;
    await fake?.close();
    await t?.drop();
  });

  describe("authorisation", () => {
    it("builds the caller's own brief with the first three items and the rest as more", async () => {
      const brief = await getBrief(t.db, owner, "shopping", null);
      expect(brief).toMatchObject({ module: "shopping", status: "ok", instanceId: null, href: "/shopping", more: 2, refreshSeconds: 60, private: false });
      expect(brief!.figures).toEqual([{ key: "toBuy", value: 5, unit: "count" }]);
      expect(brief!.items).toHaveLength(3);
    });

    it("shows a shared instance with the owner's data, labelled by instance id in the href", async () => {
      const brief = await getBrief(t.db, alice, "shopping", ownerShopping);
      expect(brief).toMatchObject({ instanceId: ownerShopping, href: `/shopping?instance=${ownerShopping}` });
      expect(brief!.figures[0]!.value).toBe(5);
      // Without ?instance= alice sees her own (empty) list, not the owner's.
      expect((await getBrief(t.db, alice, "shopping", null))!.figures[0]!.value).toBe(0);
    });

    it("answers not found for an instance that is not shared, another module, or a malformed id", async () => {
      expect(await getBrief(t.db, mallory, "shopping", ownerShopping)).toBeNull();
      expect(await getBrief(t.db, alice, "calendar", ownerShopping)).toBeNull();
      expect(await getBrief(t.db, alice, "calendar", ownerCalendar)).toBeNull();
      expect(await getBrief(t.db, alice, "shopping", "not-a-uuid")).toBeNull();
    });

    it("has no brief for smartHome, apps or unknown modules", async () => {
      for (const m of ["smartHome", "apps", "nope"]) expect(await getBrief(t.db, owner, m, null)).toBeNull();
    });

    it("never shows the server brief to a member, even with a stray instance", async () => {
      expect(await getBrief(t.db, owner, "server", null)).toBeNull();
      expect(await getBrief(t.db, owner, "server", ownerShopping)).toBeNull();
      const brief = await getBrief(t.db, admin, "server", null);
      // No worker sample and no Docker in the test: a warning, not an error and not a throw.
      expect(brief).toMatchObject({ module: "server", status: "warning", reason: "unavailable", href: "/server", refreshSeconds: 30 });
      expect(brief!.detail).toEqual({ containers: null });
    });
  });

  describe("tiles", () => {
    it("lists a member's own modules in menu order, without system modules", async () => {
      const tiles = await listBriefTiles(t.db, mallory);
      expect(tiles.map((x) => x.module)).toEqual(["calendar", "tasks", "finance", "nutrition", "shopping", "smartHome", "printer"]);
      expect(tiles.every((x) => x.instanceId === null && x.sharedBy === null)).toBe(true);
      expect(tiles.find((x) => x.module === "smartHome")!.kind).toBe("link");
      expect(tiles.find((x) => x.module === "shopping")).toMatchObject({ kind: "brief", href: "/shopping" });
    });

    it("adds server and apps (apps as a link) for admins", async () => {
      const tiles = await listBriefTiles(t.db, admin);
      expect(tiles.map((x) => x.module)).toEqual(["calendar", "tasks", "finance", "nutrition", "shopping", "server", "apps", "smartHome", "printer"]);
      expect(tiles.find((x) => x.module === "server")!.kind).toBe("brief");
      expect(tiles.find((x) => x.module === "apps")!.kind).toBe("link");
    });

    it("puts shared instances after the own ones, labelled with who shared them", async () => {
      const tiles = await listBriefTiles(t.db, alice);
      const shared = tiles.filter((x) => x.sharedBy);
      expect(shared).toEqual([{ module: "shopping", kind: "brief", instanceId: ownerShopping, href: `/shopping?instance=${ownerShopping}`, title: null, sharedBy: { id: owner.id, name: "OWNER" } }]);
      expect(tiles.at(-1)).toBe(shared[0]);
    });
  });

  describe("modules", () => {
    it("nutrition: calories against the goal and the meals logged today", async () => {
      const today = israelDay(new Date());
      const base = { userId: owner.id, day: today, amount: 1, unit: "unit" as const, protein: 0, carbs: 0, fat: 0 };
      await t.db.insert(schema.nutritionEntries).values([
        { ...base, meal: "breakfast", name: "Toast", calories: 300 },
        { ...base, meal: "dinner", name: "Pasta", calories: 650 },
      ]);
      expect((await getBrief(t.db, owner, "nutrition", null))!.figures).toEqual([{ key: "calories", value: 950, unit: "kcal", max: null }]);
      await t.db.insert(schema.nutritionGoals).values({ userId: owner.id, calories: 2000, protein: null, carbs: null, fat: null });
      const brief = await getBrief(t.db, owner, "nutrition", null);
      expect(brief).toMatchObject({ status: "ok", refreshSeconds: 120, detail: { meals: ["breakfast", "dinner"] } });
      expect(brief!.figures).toEqual([{ key: "calories", value: 950, unit: "kcal", max: 2000 }]);
    });

    it("finance: not_configured without connections, private, and sync_failed when the last sync failed", async () => {
      expect(await getBrief(t.db, mallory, "finance", null)).toMatchObject({ status: "not_configured", reason: "not_connected", private: true });
      const conn = async (status: "ok" | "error") => {
        const [row] = await t.db.insert(schema.financeConnections).values({ userId: owner.id, provider: "hapoalim", label: status, credentialsEnc: "x", status }).returning({ id: schema.financeConnections.id });
        return row!.id;
      };
      const good = await conn("ok");
      await t.db.insert(schema.financeAccounts).values({ connectionId: good, userId: owner.id, kind: "bank", externalId: "1", balance: 1234.5, balanceAt: new Date() });
      let brief = await getBrief(t.db, owner, "finance", null);
      expect(brief).toMatchObject({ status: "ok", private: true, refreshSeconds: 600 });
      expect(brief!.figures).toEqual([
        { key: "balance", value: 1234.5, unit: "money", currency: "ILS" },
        { key: "monthSpending", value: 0, unit: "money", currency: "ILS" },
      ]);
      await conn("error");
      brief = await getBrief(t.db, owner, "finance", null);
      expect(brief).toMatchObject({ status: "warning", reason: "sync_failed" });
    });

    it("calendar, tasks and printer are not_configured until connected", async () => {
      for (const m of ["calendar", "tasks", "printer"]) {
        expect(await getBrief(t.db, mallory, m, null), m).toMatchObject({ status: "not_configured", reason: "not_connected", figures: [], items: [] });
      }
    });

    it("tasks: counts due today and overdue and keeps three titles (fake Google)", async () => {
      await saveOAuthClient(t.db, owner.id, { clientId: "client-id-123", clientSecret: "client-secret-123", redirectUri: "https://panel.example/api/v1/calendar/oauth/callback" });
      await completeAuthorization(t.db, owner.id, "good-code");
      const list = await createTaskList(t.db, owner.id, "Errands");
      const today = israelDay(new Date());
      for (const [title, due] of [["Late one", "2020-01-01"], ["A", today], ["B", today], ["C", today], ["Later", "2999-01-01"]] as const) await createTask(t.db, owner.id, list.id, { title, due });
      const brief = await getBrief(t.db, owner, "tasks", null);
      expect(brief).toMatchObject({ status: "ok", refreshSeconds: 120, more: 1 });
      expect(brief!.figures).toEqual([
        { key: "dueToday", value: 3, unit: "count" },
        { key: "overdue", value: 1, unit: "count" },
      ]);
      // Overdue first; tasks due the same day keep Google's order, which the fake does not promise.
      expect(brief!.items.map((i) => i.text)[0]).toBe("Late one");
      expect(brief!.items).toHaveLength(3);
      expect(brief!.items[0]!.tone).toBe("danger");
    });
  });

  describe("brief widget blocks", () => {
    const block = (module: string, source?: string) => ({ id: "w", type: "brief", grid: { x: 0, y: 0, w: 4, h: 3 }, config: { module }, ...(source ? { source: { instanceId: source } } : {}) });

    it("loads the brief for own and shared sources and refuses everything else", async () => {
      const own = await loadWidgetData(t.db, owner, block("shopping", ownerShopping));
      expect(own).toMatchObject({ type: "brief", permission: "owner", data: { module: "shopping" } });
      expect(await loadWidgetData(t.db, alice, block("shopping", ownerShopping))).toMatchObject({ permission: "view", data: { module: "shopping" } });
      expect(await loadWidgetData(t.db, mallory, block("shopping", ownerShopping))).toEqual({ type: "brief", error: "not_found" });
      // A source of another module than config.module reads as no access.
      expect(await loadWidgetData(t.db, owner, block("calendar", ownerShopping))).toEqual({ type: "brief", error: "not_found" });
      expect(await loadWidgetData(t.db, owner, block("shopping"))).toEqual({ type: "brief", error: "not_found" });
      expect(await loadWidgetData(t.db, owner, block("smartHome", ownerShopping))).toEqual({ type: "brief", error: "not_found" });
    });

    it("the server brief needs no source and is admin only", async () => {
      expect(await loadWidgetData(t.db, admin, block("server"))).toMatchObject({ type: "brief", data: { module: "server" } });
      expect(await loadWidgetData(t.db, owner, block("server"))).toEqual({ type: "brief", error: "not_found" });
    });

    it("layout rules: source required except for server; server only for admins", () => {
      const layout = (b: object) => ({ schemaVersion: 1, columns: 12, blocks: [b] });
      expect(validateLayout(layout(block("shopping", ownerShopping)), "member").ok).toBe(true);
      expect(validateLayout(layout(block("shopping")), "member").ok).toBe(false);
      expect(validateLayout(layout(block("server")), "admin").ok).toBe(true);
      expect(validateLayout(layout(block("server")), "member").ok).toBe(false);
      expect(validateLayout(layout(block("smartHome", ownerShopping)), "member").ok).toBe(false);
    });
  });
});
