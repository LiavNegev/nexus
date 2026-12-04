import { randomBytes } from "node:crypto";
import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canItem, canWholeInstance, ensureInstances, itemAccess, listInstances, ownInstance, resolveAccess, visibleItems } from "./authz";
import { getBrief } from "./briefs";
import { completeAuthorization, createCalendarEvent, getCalendarState, listEventsInRange, saveOAuthClient, updateCalendarEvent } from "./calendar-store";
import { createShare, deleteShare, getSharingOverview, listShareItems, listShares, updateShare } from "./sharing";
import { israelDay } from "./finance";
import { createTask, createTaskList, getTaskLists } from "./tasks-store";
import { startFakeGoogle, type FakeGoogle } from "./testing/fake-google";

// Needs Postgres (TEST_DATABASE_URL); skipped otherwise. Google is a fake over HTTP.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("per-item sharing (ADR-022, real database)", () => {
  let t: TestDatabase;
  let fake: FakeGoogle;
  const saved = { ...process.env };
  const ids = { owner: "s-owner", other: "s-other", ann: "s-ann", bob: "s-bob", cy: "s-cy", mallory: "s-mallory" };
  let inst: Record<string, string> = {};
  let calA = "";
  let calB = "";
  let listA = "";
  let listB = "";

  const user = (id: string) => t.db.insert(schema.user).values({ id, name: id.replace("s-", "").toUpperCase(), email: `${id}@example.test` });
  const day = new Date("2026-06-10T10:00:00Z");
  const range = [new Date("2026-06-10T00:00:00Z"), new Date("2026-06-11T00:00:00Z")] as const;

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    fake = await startFakeGoogle();
    process.env.GOOGLE_API_BASE_URL = fake.url;
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${fake.url}/token`;
    process.env.GOOGLE_OAUTH_REVOKE_URL = `${fake.url}/revoke`;
    t = await createTestDatabase();
    for (const id of Object.values(ids)) {
      await user(id);
      await ensureInstances(t.db, id);
    }
    inst = Object.fromEntries(await Promise.all(["shopping", "calendar", "tasks", "finance", "nutrition", "smartHome", "printer"].map(async (m) => [m, (await ownInstance(t.db, ids.owner, m as "shopping")).instanceId])));

    await saveOAuthClient(t.db, ids.owner, { clientId: "client-id-123", clientSecret: "client-secret-123", redirectUri: "https://panel.example/api/v1/calendar/oauth/callback" });
    await completeAuthorization(t.db, ids.owner, "good-code");
    const [account] = await t.db.select().from(schema.calendarAccounts);
    const cal = async (name: string, googleId: string) =>
      (await t.db.insert(schema.calendars).values({ accountId: account!.id, userId: ids.owner, googleId, name, writable: true, selected: true }).returning({ id: schema.calendars.id }))[0]!.id;
    calA = await cal("Family", "g-a");
    calB = await cal("Work", "g-b");
    for (const [calendarId, title] of [[calA, "Dinner"], [calB, "Board meeting"]] as const) {
      await t.db.insert(schema.calendarEvents).values({ calendarId, googleId: `e-${title}`, title, startAt: day, endAt: new Date(day.getTime() + 3600_000) });
    }
    listA = (await createTaskList(t.db, ids.owner, "Home")).id;
    listB = (await createTaskList(t.db, ids.owner, "Work")).id;
  }, 60_000);

  afterAll(async () => {
    process.env = saved;
    await fake?.close();
    await t?.drop();
  });

  const share = (module: string, granteeId: string, permission: "view" | "edit", itemKey: string | null = null) =>
    createShare(t.db, { instanceId: inst[module]!, ownerId: ids.owner, granteeId, permission, itemKey });

  describe("what can be shared", () => {
    it("lists the owner's calendars and task lists as items, nothing for shopping / smart home", async () => {
      expect((await listShareItems(t.db, ids.owner, "calendar")).map((i) => i.name).sort()).toEqual(["Family", "Work"]);
      expect((await listShareItems(t.db, ids.owner, "tasks")).map((i) => i.name).sort()).toEqual(["Home", "My tasks", "Work"]);
      expect(await listShareItems(t.db, ids.owner, "shopping")).toEqual([]);
      expect(await listShareItems(t.db, ids.owner, "smartHome")).toEqual([]);
    });

    it("refuses finance, nutrition and printer (not_shareable)", async () => {
      for (const m of ["finance", "nutrition", "printer"]) expect(await share(m, ids.ann, "view"), m).toEqual({ ok: false, error: "not_shareable" });
    });

    it("refuses an item for shopping / smart home, and items that are not the owner's (invalid_item)", async () => {
      expect(await share("shopping", ids.ann, "view", calA)).toEqual({ ok: false, error: "invalid_item" });
      expect(await share("smartHome", ids.ann, "view", "x")).toEqual({ ok: false, error: "invalid_item" });
      expect(await share("calendar", ids.ann, "view", "00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "invalid_item" });
      expect(await share("tasks", ids.ann, "view", "no-such-list")).toEqual({ ok: false, error: "invalid_item" });
      // Another user's calendar id is not "one of the owner's calendars".
      expect(await createShare(t.db, { instanceId: inst.calendar!, ownerId: ids.owner, granteeId: ids.ann, permission: "view", itemKey: await otherCalendar() })).toEqual({ ok: false, error: "invalid_item" });
    });

    it("refuses sharing with yourself or an unknown user, and someone else's instance", async () => {
      expect(await share("shopping", ids.owner, "view")).toEqual({ ok: false, error: "self" });
      expect(await share("shopping", "nobody", "view")).toEqual({ ok: false, error: "unknown_user" });
      const theirs = (await ownInstance(t.db, ids.other, "shopping")).instanceId;
      expect(await createShare(t.db, { instanceId: theirs, ownerId: ids.owner, granteeId: ids.ann, permission: "view" })).toEqual({ ok: false, error: "not_shareable" });
    });

    async function otherCalendar() {
      await saveOAuthClient(t.db, ids.other, { clientId: "client-id-456", clientSecret: "client-secret-456", redirectUri: "https://panel.example/api/v1/calendar/oauth/callback" });
      const [acc] = await t.db.select().from(schema.calendarAccounts).where(eq(schema.calendarAccounts.userId, ids.other));
      const [row] = await t.db.insert(schema.calendars).values({ accountId: acc!.id, userId: ids.other, googleId: "o-1", name: "Other", writable: true }).returning({ id: schema.calendars.id });
      return row!.id;
    }
  });

  describe("access resolution", () => {
    it("an item share gives the grantee only that item, at its permission", async () => {
      expect(await share("calendar", ids.ann, "edit", calA)).toMatchObject({ ok: true, replaced: false });
      const access = (await resolveAccess(t.db, ids.ann, "calendar", inst.calendar, "view"))!;
      expect(access).toMatchObject({ ownerId: ids.owner, access: "edit", base: null, items: { [calA]: "edit" } });
      expect(canItem(access, calA, "edit")).toBe(true);
      expect(canItem(access, calB, "view")).toBe(false);
      expect(itemAccess(access, calB)).toBeNull();
      expect([...visibleItems(access)!]).toEqual([calA]);
      expect(canWholeInstance(access, "view")).toBe(false);
      // The item share is not owner access.
      expect(await resolveAccess(t.db, ids.ann, "calendar", inst.calendar, "owner")).toBeNull();
    });

    it("the owner has full access to every item", async () => {
      const access = (await resolveAccess(t.db, ids.owner, "calendar", inst.calendar, "owner"))!;
      expect(canItem(access, calB, "owner")).toBe(true);
      expect(visibleItems(access)).toBeNull();
    });

    it("whole share + item share: the stronger permission wins per item", async () => {
      await share("calendar", ids.bob, "view");
      await share("calendar", ids.bob, "edit", calB);
      const access = (await resolveAccess(t.db, ids.bob, "calendar", inst.calendar, "view"))!;
      expect(access.base).toBe("view");
      expect(itemAccess(access, calA)).toBe("view");
      expect(itemAccess(access, calB)).toBe("edit");
      expect(visibleItems(access)).toBeNull();
      // A later whole edit wins over the item's view.
      await share("calendar", ids.cy, "edit");
      await share("calendar", ids.cy, "view", calA);
      expect(itemAccess((await resolveAccess(t.db, ids.cy, "calendar", inst.calendar, "view"))!, calA)).toBe("edit");
    });

    it("sharing the same item again replaces the permission; it is one share", async () => {
      expect(await share("calendar", ids.ann, "view", calA)).toMatchObject({ ok: true, replaced: true, share: { permission: "view", itemKey: calA, itemName: "Family" } });
      expect((await listShares(t.db, inst.calendar!)).filter((s) => s.grantee.id === ids.ann)).toHaveLength(1);
      expect(await resolveAccess(t.db, ids.ann, "calendar", inst.calendar, "edit")).toBeNull();
    });

    it("a share row on finance, nutrition or the printer grants nothing, and even the owner's instance id is the only way in", async () => {
      for (const m of ["finance", "nutrition", "printer"] as const) {
        await t.db.insert(schema.shares).values({ instanceId: inst[m]!, granteeId: ids.mallory, permission: "edit" });
        expect(await resolveAccess(t.db, ids.mallory, m, inst[m], "view"), m).toBeNull();
        expect(await resolveAccess(t.db, ids.owner, m, inst[m], "owner"), m).not.toBeNull();
      }
      expect((await listInstances(t.db, ids.mallory)).shared.map((i) => i.module)).not.toContain("finance");
    });

    it("revoking applies to the very next resolution", async () => {
      const made = await share("shopping", ids.mallory, "edit");
      expect(made.ok && (await resolveAccess(t.db, ids.mallory, "shopping", inst.shopping, "edit"))).toBeTruthy();
      expect(await deleteShare(t.db, ids.owner, inst.shopping!, made.ok ? made.share.id : "")).toMatchObject({ granteeId: ids.mallory, module: "shopping", itemKey: null, permission: "edit" });
      expect(await resolveAccess(t.db, ids.mallory, "shopping", inst.shopping, "view")).toBeNull();
    });

    it("downgrading applies to the very next resolution", async () => {
      const made = await share("smartHome", ids.mallory, "edit");
      expect(await resolveAccess(t.db, ids.mallory, "smartHome", inst.smartHome, "edit")).not.toBeNull();
      if (made.ok) await updateShare(t.db, inst.smartHome!, made.share.id, "view");
      expect(await resolveAccess(t.db, ids.mallory, "smartHome", inst.smartHome, "edit")).toBeNull();
      expect(await resolveAccess(t.db, ids.mallory, "smartHome", inst.smartHome, "view")).not.toBeNull();
    });

    it("an instance shared item by item is still one instance in the caller's list", async () => {
      await share("calendar", ids.ann, "view", calB);
      const calendars = (await listInstances(t.db, ids.ann)).shared.filter((i) => i.module === "calendar");
      expect(calendars).toHaveLength(1);
    });
  });

  describe("calendar data", () => {
    it("shows an item grantee only the shared calendar and its events", async () => {
      const only = new Set([calA]);
      expect((await listEventsInRange(t.db, ids.owner, ...range, only)).map((e) => e.title)).toEqual(["Dinner"]);
      expect((await listEventsInRange(t.db, ids.owner, ...range, null)).map((e) => e.title).sort()).toEqual(["Board meeting", "Dinner"]);
      expect(await listEventsInRange(t.db, ids.owner, ...range, new Set())).toEqual([]);
      expect((await getCalendarState(t.db, ids.owner, only)).calendars.map((c) => c.name)).toEqual(["Family"]);
    });

    it("marks calendars the caller may not write to as read-only", async () => {
      const state = await getCalendarState(t.db, ids.owner, null, (id) => id === calA);
      expect(Object.fromEntries(state.calendars.map((c) => [c.name, c.writable]))).toEqual({ Family: true, Work: false });
    });

    it("refuses writes on a calendar the guard does not allow (reported as not found)", async () => {
      const deny = (id: string) => id === calA;
      const input = { title: "x", allDay: false, start: "2026-06-10T12:00:00", end: "2026-06-10T13:00:00" };
      await expect(createCalendarEvent(t.db, ids.owner, calB, input, deny)).rejects.toMatchObject({ code: "not_found" });
      const [event] = await t.db.select().from(schema.calendarEvents).where(eq(schema.calendarEvents.calendarId, calB));
      await expect(updateCalendarEvent(t.db, ids.owner, event!.id, input, "this", deny)).rejects.toMatchObject({ code: "not_found" });
    });
  });

  describe("task lists", () => {
    it("shows only the shared lists", async () => {
      expect((await getTaskLists(t.db, ids.owner, new Set([listB]))).lists.map((l) => l.title)).toEqual(["Work"]);
      expect((await getTaskLists(t.db, ids.owner)).lists).toHaveLength(3);
    });

    it("item shares on a task list resolve per list", async () => {
      await share("tasks", ids.ann, "edit", listA);
      await share("tasks", ids.ann, "view", listB);
      const access = (await resolveAccess(t.db, ids.ann, "tasks", inst.tasks, "view"))!;
      expect([itemAccess(access, listA), itemAccess(access, listB)]).toEqual(["edit", "view"]);
    });
  });

  describe("the Shared area and labels", () => {
    it("lists what is shared with me (with owner, item name and href) and what I shared", async () => {
      const mine = await getSharingOverview(t.db, ids.ann);
      const tasks = mine.sharedWithMe.filter((s) => s.module === "tasks");
      expect(tasks.map((s) => s.itemName).sort()).toEqual(["Home", "Work"]);
      expect(tasks.find((s) => s.itemKey === listA)).toMatchObject({ owner: { id: ids.owner, name: "OWNER" }, permission: "edit", href: `/tasks?instance=${inst.tasks}&list=${encodeURIComponent(listA)}` });
      expect(mine.sharedWithMe.find((s) => s.module === "calendar" && s.itemKey === calA)).toMatchObject({ itemName: "Family", href: `/calendar?instance=${inst.calendar}` });
      // Non-shareable rows that exist anyway are never shown.
      expect((await getSharingOverview(t.db, ids.mallory)).sharedWithMe.map((s) => s.module)).not.toContain("finance");
      expect(mine.sharedByMe).toEqual([]);

      const theirs = await getSharingOverview(t.db, ids.owner);
      expect(theirs.sharedWithMe).toEqual([]);
      expect(theirs.sharedByMe.length).toBeGreaterThan(4);
      expect(theirs.sharedByMe.find((s) => s.grantee.id === ids.bob && s.itemKey === calB)).toMatchObject({ itemName: "Work", permission: "edit", module: "calendar" });
      expect(theirs.sharedByMe.map((s) => s.module)).not.toContain("finance");
    });
  });

  describe("briefs", () => {
    it("an item share shows only the shared calendar's events", async () => {
      const brief = await getBrief(t.db, { id: ids.cy, role: "member" }, "calendar", inst.calendar!, day);
      // Cy has everything (whole edit); Ann has Family and Work as items. Check Ann with Family only below.
      expect(brief).not.toBeNull();
      await t.db.delete(schema.shares).where(and(eq(schema.shares.granteeId, ids.ann), eq(schema.shares.itemKey, calB)));
      const ann = await getBrief(t.db, { id: ids.ann, role: "member" }, "calendar", inst.calendar!, new Date("2026-06-10T08:00:00Z"));
      expect(ann).toMatchObject({ instanceId: inst.calendar });
      expect((ann!.detail as { today: { title: string }[] }).today.map((e) => e.title)).toEqual(["Dinner"]);
    });

    it("an item share shows only the shared task lists", async () => {
      const due = israelDay(day);
      await createTask(t.db, ids.owner, listA, { title: "A-task", due });
      await createTask(t.db, ids.owner, listB, { title: "B-task", due });
      const asAnn = { id: ids.ann, role: "member" as const };
      expect((await getBrief(t.db, asAnn, "tasks", inst.tasks!, day))!.items.map((i) => i.text).sort()).toEqual(["A-task", "B-task"]);
      await t.db.delete(schema.shares).where(and(eq(schema.shares.granteeId, ids.ann), eq(schema.shares.itemKey, listB)));
      const brief = await getBrief(t.db, asAnn, "tasks", inst.tasks!, day);
      expect(brief!.items.map((i) => i.text)).toEqual(["A-task"]);
      expect(brief!.figures[0]).toMatchObject({ key: "dueToday", value: 1 });
    });
  });
});
