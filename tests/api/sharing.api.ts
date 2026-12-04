import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeGoogle, type FakeGoogle } from "../../packages/core/src/testing/fake-google";
import { Client, connect, seedUser, signIn } from "./helpers";

/**
 * Per-item sharing (ADR-022) over real HTTP: the Shared area endpoints, item-level calendar and
 * task-list shares, view versus edit, immediate revoke, and the audit trail. Google is the fake
 * from global-setup; calendars and events are seeded straight into the database (the fake has none).
 * Convention kept from withModule: a caller without the needed permission gets 404, never 403.
 */
const FAKE_PORT = 3202;
const STATE_COOKIE = "panel_gcal_state";
const db = connect();
let fake: FakeGoogle;
let owner: Client;
let ann: Client;
let bob: Client;
let stranger: Client;
let ids: Record<string, string> = {};
const inst: Record<string, string> = {};
let calA = "";
let calB = "";
let listHome = "";
let listWork = "";
const NOW = Date.now();
const FROM = new Date(NOW - 3_600_000).toISOString();
const TO = new Date(NOW + 2 * 86_400_000).toISOString();
const events = (client: Client, query = "") => client.get(`/api/v1/calendar/events?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}&instance=${inst.calendar}${query}`);
const titles = (reply: { body: { events: { title: string }[] } }) => reply.body.events.map((e) => e.title).sort();

beforeAll(async () => {
  fake = await startFakeGoogle(FAKE_PORT);
  const users = { owner: await seedUser(db.db, "SOwner"), ann: await seedUser(db.db, "SAnn"), bob: await seedUser(db.db, "SBob"), stranger: await seedUser(db.db, "SStranger") };
  ids = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.id]));
  [owner, ann, bob, stranger] = await Promise.all([signIn(users.owner.email), signIn(users.ann.email), signIn(users.bob.email), signIn(users.stranger.email)]);
  for (const i of (await owner.get("/api/v1/instances")).body.own as { id: string; module: string }[]) inst[i.module] = i.id;

  // Connect Google for the owner (server-level client from the test environment).
  const start = await owner.get("/api/v1/calendar/oauth/start");
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  await owner.request("GET", `/api/v1/calendar/oauth/callback?code=good-code&state=${state}`, undefined, { Cookie: `${owner.cookie}; ${STATE_COOKIE}=${state}` });

  // Two task lists through the API, two calendars with one event each through the database.
  listHome = (await owner.post("/api/v1/tasks/lists", { title: "Home" })).body.id;
  listWork = (await owner.post("/api/v1/tasks/lists", { title: "Work" })).body.id;
  await owner.post(`/api/v1/tasks/lists/${listHome}/tasks`, { title: "buy bread" });
  await owner.post(`/api/v1/tasks/lists/${listWork}/tasks`, { title: "file report" });
  const account = (await db.pool.query<{ id: string }>("select id from calendar_accounts where user_id = $1", [ids.owner])).rows[0];
  const cal = async (name: string, googleId: string) =>
    (await db.db.insert(schema.calendars).values({ accountId: account!.id, userId: ids.owner!, googleId, name, writable: true, selected: true }).returning({ id: schema.calendars.id }))[0]!.id;
  calA = await cal("Family", "sg-a");
  calB = await cal("Work cal", "sg-b");
  for (const [calendarId, title] of [[calA, "Family dinner"], [calB, "Board meeting"]] as const) {
    await db.db.insert(schema.calendarEvents).values({ calendarId, googleId: `se-${title}`, title, startAt: new Date(NOW + 3_600_000), endAt: new Date(NOW + 7_200_000) });
  }
  await owner.post("/api/v1/shopping/items", { name: "owner-bread" });
}, 120_000);

afterAll(async () => {
  await fake.close();
  await db.pool.end();
});

const boardMeetingOf = async () => (await db.pool.query<{ id: string }>("select id from calendar_events where calendar_id = $1", [calB])).rows[0]!;
const auditOf = async (actor: string) => (await db.pool.query<{ action: string; target: string; meta: Record<string, unknown> }>("select action, target, meta from audit_log where actor_id = $1 order by id desc", [actor])).rows;

const shareTo = (module: string, grantee: string, permission: "view" | "edit", itemKey?: string | null) =>
  owner.post(`/api/v1/instances/${inst[module]}/shares`, { granteeId: grantee, permission, ...(itemKey === undefined ? {} : { itemKey }) });

describe("what can be shared", () => {
  it("GET /instances/{id}/items: calendars and task lists for the owner, empty for shopping and smart home", async () => {
    expect(((await owner.get(`/api/v1/instances/${inst.calendar}/items`)).body.items as { name: string }[]).map((i) => i.name).sort()).toEqual(["Family", "Work cal"]);
    expect(((await owner.get(`/api/v1/instances/${inst.tasks}/items`)).body.items as { name: string }[]).map((i) => i.name)).toEqual(expect.arrayContaining(["Home", "Work"]));
    expect((await owner.get(`/api/v1/instances/${inst.shopping}/items`)).body).toEqual({ items: [] });
    expect((await owner.get(`/api/v1/instances/${inst.smartHome}/items`)).body).toEqual({ items: [] });
  });

  it("items are owner-only and 404 for private modules", async () => {
    for (const who of [ann, stranger]) expect((await who.get(`/api/v1/instances/${inst.calendar}/items`)).status).toBe(404);
    for (const m of ["finance", "nutrition", "printer"]) expect((await owner.get(`/api/v1/instances/${inst[m]}/items`)).status, m).toBe(404);
    expect((await new Client().get(`/api/v1/instances/${inst.calendar}/items`)).status).toBe(401);
  });

  it("refuses private modules (not_shareable), foreign items and items on shopping / smart home (invalid_item)", async () => {
    for (const m of ["finance", "nutrition", "printer"]) {
      const reply = await shareTo(m, ids.ann!, "view");
      expect([reply.status, reply.body], m).toEqual([400, { error: "not_shareable" }]);
    }
    for (const [module, key] of [["calendar", "00000000-0000-4000-8000-000000000000"], ["calendar", "not-a-calendar"], ["tasks", "no-such-list"], ["shopping", calA], ["smartHome", "x"]] as const) {
      const reply = await shareTo(module, ids.ann!, "view", key);
      expect([reply.status, reply.body], `${module}:${key}`).toEqual([400, { error: "invalid_item" }]);
    }
    // A user cannot share someone else's instance, nor an item through it.
    expect((await stranger.post(`/api/v1/instances/${inst.calendar}/shares`, { granteeId: ids.ann, permission: "view", itemKey: calA })).status).toBe(404);
    expect((await ann.post(`/api/v1/instances/${inst.shopping}/shares`, { granteeId: ids.bob, permission: "edit" })).status).toBe(404);
    expect((await owner.post(`/api/v1/instances/${inst.calendar}/shares`, { granteeId: ids.ann, permission: "view", itemKey: 5 })).status).toBe(400);
  });
});

describe("no share, no access", () => {
  it("a stranger gets 404 for another user's shopping, calendar, tasks and smart home", async () => {
    const q = (module: string) => `?instance=${inst[module]}`;
    expect((await stranger.get(`/api/v1/shopping${q("shopping")}`)).status).toBe(404);
    expect((await stranger.get(`/api/v1/calendar${q("calendar")}`)).status).toBe(404);
    expect((await events(stranger)).status).toBe(404);
    expect((await stranger.get(`/api/v1/tasks/lists${q("tasks")}`)).status).toBe(404);
    expect((await stranger.get(`/api/v1/tasks/lists/${listHome}/tasks${q("tasks")}`)).status).toBe(404);
    expect((await stranger.get(`/api/v1/smart-home/rooms${q("smartHome")}`)).status).toBe(404);
    for (const m of ["finance", "nutrition", "printer"]) expect((await stranger.get(`/api/v1/${m}${q(m)}`)).status, m).toBe(404);
  });
});

describe("calendar: one calendar shared", () => {
  it("shows only the shared calendar and its events, and cannot write", async () => {
    const made = await shareTo("calendar", ids.ann!, "view", calA);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ itemKey: calA, itemName: "Family", permission: "view", grantee: { id: ids.ann } });

    expect(titles(await events(ann))).toEqual(["Family dinner"]);
    expect(titles(await events(owner))).toEqual(["Board meeting", "Family dinner"]);
    const state = (await ann.get(`/api/v1/calendar?instance=${inst.calendar}`)).body;
    expect(state.calendars.map((c: { name: string }) => c.name)).toEqual(["Family"]);
    expect(state.calendars[0].writable).toBe(false);

    const event = { title: "x", allDay: false, start: "2026-12-10T10:00:00Z", end: "2026-12-10T11:00:00Z" };
    expect((await ann.post(`/api/v1/calendar/events?instance=${inst.calendar}`, { ...event, calendarId: calA })).status).toBe(404);
    expect((await ann.post(`/api/v1/calendar/events?instance=${inst.calendar}`, { ...event, calendarId: calB })).status).toBe(404);
    const boardMeeting = await boardMeetingOf();
    expect((await ann.patch(`/api/v1/calendar/events/${boardMeeting.id}?instance=${inst.calendar}`, event)).status).toBe(404);
    expect((await ann.delete(`/api/v1/calendar/events/${boardMeeting.id}?instance=${inst.calendar}`)).status).toBe(404);
    // Changing which calendars the owner shows is the owner's own setting.
    expect((await ann.patch(`/api/v1/calendar/calendars/${calA}?instance=${inst.calendar}`, { selected: false })).status).toBe(404);
  });

  it("an edit item share cannot write to the owner's other calendars either", async () => {
    expect((await shareTo("calendar", ids.ann!, "edit", calA)).status).toBe(201); // replaces the view share: one share per item and person
    const boardMeeting = await boardMeetingOf();
    const event = { title: "x", allDay: false, start: "2026-12-10T10:00:00Z", end: "2026-12-10T11:00:00Z" };
    expect((await ann.patch(`/api/v1/calendar/events/${boardMeeting.id}?instance=${inst.calendar}`, event)).status).toBe(404);
    expect((await ann.get(`/api/v1/calendar?instance=${inst.calendar}`)).body.calendars[0].writable).toBe(true);
    const shares = (await owner.get(`/api/v1/instances/${inst.calendar}/shares`)).body.shares as { grantee: { id: string }; itemKey: string }[];
    expect(shares.filter((s) => s.grantee.id === ids.ann && s.itemKey === calA)).toHaveLength(1);
  });

  it("a whole-calendar share plus an item share: the stronger permission wins for that item", async () => {
    await shareTo("calendar", ids.bob!, "view");
    await shareTo("calendar", ids.bob!, "edit", calB);
    expect(titles(await events(bob))).toEqual(["Board meeting", "Family dinner"]);
    const writable = Object.fromEntries((await bob.get(`/api/v1/calendar?instance=${inst.calendar}`)).body.calendars.map((c: { name: string; writable: boolean }) => [c.name, c.writable]));
    expect(writable).toEqual({ Family: false, "Work cal": true });
  });
});

describe("tasks: one list shared, view then edit, then revoked", () => {
  const q = () => `?instance=${inst.tasks}`;
  let shareId = "";

  it("shows only the shared list; the other list is 404", async () => {
    const made = await shareTo("tasks", ids.ann!, "view", listHome);
    expect(made.body).toMatchObject({ itemKey: listHome, itemName: "Home" });
    shareId = made.body.id;
    expect(((await ann.get(`/api/v1/tasks/lists${q()}`)).body.lists as { title: string }[]).map((l) => l.title)).toEqual(["Home"]);
    expect(((await ann.get(`/api/v1/tasks/lists/${listHome}/tasks${q()}`)).body.tasks as { title: string }[]).map((t) => t.title)).toEqual(["buy bread"]);
    expect((await ann.get(`/api/v1/tasks/lists/${listWork}/tasks${q()}`)).status).toBe(404);
  });

  it("view only: no writes anywhere (404)", async () => {
    expect((await ann.post(`/api/v1/tasks/lists/${listHome}/tasks${q()}`, { title: "nope" })).status).toBe(404);
    expect((await ann.post(`/api/v1/tasks/lists${q()}`, { title: "nope" })).status).toBe(404);
    expect((await ann.patch(`/api/v1/tasks/lists/${listHome}${q()}`, { title: "nope" })).status).toBe(404);
  });

  it("an upgrade to edit applies to the very next request, for that list only", async () => {
    expect((await owner.patch(`/api/v1/instances/${inst.tasks}/shares/${shareId}`, { permission: "edit" })).status).toBe(200);
    expect((await ann.post(`/api/v1/tasks/lists/${listHome}/tasks${q()}`, { title: "from ann" })).status).toBe(201);
    expect((await ann.post(`/api/v1/tasks/lists/${listWork}/tasks${q()}`, { title: "no" })).status).toBe(404);
    expect((await ann.post(`/api/v1/tasks/lists${q()}`, { title: "new list" })).status).toBe(404);
    // Moving a task into a list she may not edit is refused too.
    const task = ((await ann.get(`/api/v1/tasks/lists/${listHome}/tasks${q()}`)).body.tasks as { id: string; title: string }[]).find((t) => t.title === "from ann")!;
    expect((await ann.patch(`/api/v1/tasks/lists/${listHome}/tasks/${task.id}${q()}`, { moveToListId: listWork })).status).toBe(404);
  });

  it("a downgrade applies to the very next request", async () => {
    expect((await owner.patch(`/api/v1/instances/${inst.tasks}/shares/${shareId}`, { permission: "view" })).status).toBe(200);
    expect((await ann.post(`/api/v1/tasks/lists/${listHome}/tasks${q()}`, { title: "too late" })).status).toBe(404);
    expect((await ann.get(`/api/v1/tasks/lists/${listHome}/tasks${q()}`)).status).toBe(200);
  });

  it("revoking denies access on the very next request", async () => {
    expect((await owner.delete(`/api/v1/instances/${inst.tasks}/shares/${shareId}`)).status).toBe(204);
    expect((await ann.get(`/api/v1/tasks/lists${q()}`)).status).toBe(404);
    expect((await ann.get(`/api/v1/tasks/lists/${listHome}/tasks${q()}`)).status).toBe(404);
  });
});

describe("shopping: whole shares only; view cannot edit; revoke is immediate", () => {
  it("a view share reads but cannot update an item; after revoke even reads are 404", async () => {
    const made = await shareTo("shopping", ids.ann!, "view");
    expect(made.body).toMatchObject({ itemKey: null, itemName: null });
    const q = `?instance=${inst.shopping}`;
    const item = ((await ann.get(`/api/v1/shopping${q}`)).body.items as { id: string; name: string }[]).find((i) => i.name === "owner-bread")!;
    expect((await ann.patch(`/api/v1/shopping/items/${item.id}${q}`, { state: "in_cart" })).status).toBe(404);
    expect((await owner.delete(`/api/v1/instances/${inst.shopping}/shares/${made.body.id}`)).status).toBe(204);
    expect((await ann.get(`/api/v1/shopping${q}`)).status).toBe(404);
  });
});

describe("GET /sharing", () => {
  it("lists what is shared with me (owner, item, href) and what I shared", async () => {
    const mine = (await ann.get("/api/v1/sharing")).body;
    expect(mine.sharedByMe).toEqual([]);
    expect(mine.sharedWithMe).toHaveLength(1);
    expect(mine.sharedWithMe[0]).toMatchObject({
      instanceId: inst.calendar,
      module: "calendar",
      itemKey: calA,
      itemName: "Family",
      permission: "edit",
      owner: { id: ids.owner, name: "SOwner" },
      href: `/calendar?instance=${inst.calendar}`,
    });
    const given = (await owner.get("/api/v1/sharing")).body;
    expect(given.sharedWithMe).toEqual([]);
    expect(given.sharedByMe.map((s: { grantee: { id: string }; itemName: string | null }) => [s.grantee.id, s.itemName]).sort()).toEqual(
      [[ids.ann, "Family"], [ids.bob, "Work cal"], [ids.bob, null]].sort(),
    );
    expect((await stranger.get("/api/v1/sharing")).body).toEqual({ sharedWithMe: [], sharedByMe: [] });
    expect((await new Client().get("/api/v1/sharing")).status).toBe(401);
  });

  it("a task-list share points at the list", async () => {
    const made = await shareTo("tasks", ids.bob!, "edit", listWork);
    const row = (await bob.get("/api/v1/sharing")).body.sharedWithMe.find((s: { module: string }) => s.module === "tasks");
    expect(row.href).toBe(`/tasks?instance=${inst.tasks}&list=${encodeURIComponent(listWork)}`);
    expect((await bob.delete(`/api/v1/instances/${inst.tasks}/shares/${made.body.id}`)).status).toBe(204); // the grantee leaves
    expect((await bob.get("/api/v1/sharing")).body.sharedWithMe.some((s: { module: string }) => s.module === "tasks")).toBe(false);
  });

  it("the Shared page renders", async () => {
    for (const who of [owner, ann, stranger]) expect((await who.get("/shared")).status).toBe(200);
    expect((await new Client().get("/shared")).status).toBe(307);
  });
});

describe("audit", () => {
  it("records create, update and delete with item, grantee and permission, and no secrets", async () => {
    const share = (await auditOf(ids.owner!)).filter((r) => r.action.startsWith("share."));
    expect(new Set(share.map((r) => r.action))).toEqual(new Set(["share.create", "share.update", "share.delete"]));
    expect(share.find((r) => r.action === "share.create" && r.meta.itemKey === calA)).toMatchObject({ target: `instance:${inst.calendar}`, meta: { module: "calendar", grantee: ids.ann, permission: "view" } });
    expect(share.find((r) => r.action === "share.update" && r.meta.itemKey === listHome)).toMatchObject({ meta: { grantee: ids.ann, permission: "view" } });
    expect(share.find((r) => r.action === "share.delete" && r.meta.itemKey === listHome)).toMatchObject({ meta: { grantee: ids.ann, module: "tasks" } });
    // The grantee leaving is audited under the grantee.
    const left = (await auditOf(ids.bob!)).find((r) => r.action === "share.delete");
    expect(left?.meta).toMatchObject({ left: true, itemKey: listWork });
    expect(JSON.stringify(share)).not.toMatch(/token|secret|password/i);
  });
});
