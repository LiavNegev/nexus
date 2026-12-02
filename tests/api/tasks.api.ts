import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeGoogle, type FakeGoogle } from "../../packages/core/src/testing/fake-google";
import { Client, connect, seedUser, signIn, type Reply } from "./helpers";

/**
 * Google Tasks and the server-level Google client over real HTTP. Google itself is a fake
 * (node:http) that global-setup points the web app at; nothing here touches the internet.
 */
const FAKE_PORT = 3202;
const STATE_COOKIE = "panel_gcal_state";
const SERVER_REDIRECT = "https://panel.test.ts.net:8443/api/v1/calendar/oauth/callback";

const db = connect();
let fake: FakeGoogle;
let owner: Client;
let tasksViewer: Client;
let tasksEditor: Client;
let stranger: Client;
let calendarOnly: Client;
let newcomer: Client;
let tasksInstance = "";
let ids: Record<string, string> = {};

/** Runs the whole consent flow against the fake: start, then Google's redirect back with a code. */
async function connectGoogle(user: Client): Promise<{ start: Reply; callback: Reply }> {
  const start = await user.get("/api/v1/calendar/oauth/start");
  expect([302, 307]).toContain(start.status);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const callback = await user.request("GET", `/api/v1/calendar/oauth/callback?code=good-code&state=${state}`, undefined, {
    Cookie: `${user.cookie}; ${STATE_COOKIE}=${state}`,
  });
  return { start, callback };
}

beforeAll(async () => {
  fake = await startFakeGoogle(FAKE_PORT);
  const users = {
    owner: await seedUser(db.db, "TOwner"),
    tasksViewer: await seedUser(db.db, "TViewer"),
    tasksEditor: await seedUser(db.db, "TEditor"),
    stranger: await seedUser(db.db, "TStranger"),
    calendarOnly: await seedUser(db.db, "TCalOnly"),
    newcomer: await seedUser(db.db, "TNewcomer"),
  };
  ids = Object.fromEntries(Object.entries(users).map(([key, user]) => [key, user.id]));
  owner = await signIn(users.owner.email);
  tasksViewer = await signIn(users.tasksViewer.email);
  tasksEditor = await signIn(users.tasksEditor.email);
  stranger = await signIn(users.stranger.email);
  calendarOnly = await signIn(users.calendarOnly.email);
  newcomer = await signIn(users.newcomer.email);

  const instances = (await owner.get("/api/v1/instances")).body.own as { id: string; module: string }[];
  const byModule = Object.fromEntries(instances.map((i) => [i.module, i.id]));
  tasksInstance = byModule.tasks!;
  expect((await owner.post(`/api/v1/instances/${tasksInstance}/shares`, { granteeId: ids.tasksViewer, permission: "view" })).status).toBe(201);
  expect((await owner.post(`/api/v1/instances/${tasksInstance}/shares`, { granteeId: ids.tasksEditor, permission: "edit" })).status).toBe(201);
  // Calendar shared, Tasks not: must give no Tasks access.
  expect((await owner.post(`/api/v1/instances/${byModule.calendar}/shares`, { granteeId: ids.calendarOnly, permission: "edit" })).status).toBe(201);

  // The owner has no stored client: the server-level one (from env) is used.
  const { callback } = await connectGoogle(owner);
  expect(callback.headers.get("location")).toBe("https://panel.test.ts.net:8443/calendar?connected=1");
}, 120_000);

afterAll(async () => {
  await fake.close();
  await db.pool.end();
});

describe("server-level Google client", () => {
  it("consent asks for the Tasks scope and returns to the https address", async () => {
    const start = await newcomer.get("/api/v1/calendar/oauth/start");
    expect([302, 307]).toContain(start.status);
    const location = new URL(start.headers.get("location")!);
    expect(location.origin).toBe("https://accounts.google.com");
    expect(location.searchParams.get("client_id")).toBe("server-client-id-for-tests");
    expect(location.searchParams.get("redirect_uri")).toBe(SERVER_REDIRECT);
    expect(location.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/tasks");
  });

  it("the calendar state tells the connect screen the server client is available", async () => {
    const state = (await stranger.get("/api/v1/calendar")).body;
    expect(state.serverClient).toEqual({ configured: true, redirectUri: SERVER_REDIRECT });
  });

  it("a user with their own stored client keeps using it", async () => {
    const own = "https://own.example/api/v1/calendar/oauth/callback";
    expect((await calendarOnly.put("/api/v1/calendar/account", { clientId: "my-own-client-id", clientSecret: "my-own-client-secret", redirectUri: own })).status).toBe(200);
    const start = await calendarOnly.get("/api/v1/calendar/oauth/start");
    const location = new URL(start.headers.get("location")!);
    expect(location.searchParams.get("client_id")).toBe("my-own-client-id");
    expect(location.searchParams.get("redirect_uri")).toBe(own);
  });
});

describe("signed out", () => {
  it("answers 401", async () => {
    expect((await new Client().get("/api/v1/tasks/lists")).status).toBe(401);
  });
});

describe("owner", () => {
  it("lists, creates, renames and deletes task lists", async () => {
    const lists = await owner.get("/api/v1/tasks/lists");
    expect(lists.status).toBe(200);
    expect(lists.body.connected).toBe(true);
    expect(lists.body.lists[0]).toMatchObject({ id: "L1", title: "My tasks" });

    const created = await owner.post("/api/v1/tasks/lists", { title: "Groceries" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: "Groceries" });
    const id = created.body.id as string;
    expect((await owner.patch(`/api/v1/tasks/lists/${id}`, { title: "Food" })).body.title).toBe("Food");
    expect((await owner.delete(`/api/v1/tasks/lists/${id}`)).status).toBe(204);
    expect((await owner.delete(`/api/v1/tasks/lists/${id}`)).status).toBe(404);
  });

  it("creates, reads, edits, completes, reorders and deletes tasks", async () => {
    const a = (await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "First", notes: "n", due: "2026-12-24" })).body;
    expect(a).toMatchObject({ listId: "L1", title: "First", notes: "n", due: "2026-12-24", status: "needsAction", completedAt: null, parentId: null });
    const b = (await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "Second" })).body;
    const sub = await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "Sub", parentId: a.id });
    expect(sub.status).toBe(201);
    expect(sub.body.parentId).toBe(a.id);

    const titles = async (query = "") => ((await owner.get(`/api/v1/tasks/lists/L1/tasks${query}`)).body.tasks as { title: string }[]).map((task) => task.title);
    expect(await titles()).toEqual(expect.arrayContaining(["First", "Second", "Sub"]));

    const edited = await owner.patch(`/api/v1/tasks/lists/L1/tasks/${a.id}`, { title: "First!", due: null });
    expect(edited.body).toMatchObject({ title: "First!", due: null, notes: "n" });

    const done = await owner.patch(`/api/v1/tasks/lists/L1/tasks/${b.id}`, { status: "completed" });
    expect(done.body.status).toBe("completed");
    expect(done.body.completedAt).toEqual(expect.any(String));
    expect(await titles()).not.toContain("Second");
    expect(await titles("?showCompleted=true")).toContain("Second");
    expect((await owner.patch(`/api/v1/tasks/lists/L1/tasks/${b.id}`, { status: "needsAction" })).body).toMatchObject({ status: "needsAction", completedAt: null });

    // Reorder: Second to the top.
    await owner.patch(`/api/v1/tasks/lists/L1/tasks/${b.id}`, { previousTaskId: null });
    expect((await titles())[0]).toBe("Second");

    // To another list: new id, gone from the old one.
    const other = (await owner.post("/api/v1/tasks/lists", { title: "Elsewhere" })).body;
    const moved = await owner.patch(`/api/v1/tasks/lists/L1/tasks/${b.id}`, { moveToListId: other.id });
    expect(moved.status).toBe(200);
    expect(moved.body.listId).toBe(other.id);
    expect(await titles()).not.toContain("Second");

    expect((await owner.delete(`/api/v1/tasks/lists/L1/tasks/${a.id}`)).status).toBe(204);
    expect((await owner.delete(`/api/v1/tasks/lists/L1/tasks/${a.id}`)).status).toBe(404);
  });

  it("rejects bad bodies with 400 and unknown lists with 404", async () => {
    expect((await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "" })).status).toBe(400);
    expect((await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "x", due: "2026-02-30" })).status).toBe(400);
    expect((await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "x", extra: 1 })).status).toBe(400);
    expect((await owner.patch("/api/v1/tasks/lists/L1/tasks/whatever", {})).status).toBe(400);
    expect((await owner.post("/api/v1/tasks/lists", { title: "" })).status).toBe(400);
    expect((await owner.get("/api/v1/tasks/lists/L1/tasks?showCompleted=maybe")).status).toBe(400);
    const missing = await owner.get("/api/v1/tasks/lists/nope/tasks");
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: "not_found" });
  });

  it("answers 502 google_error without leaking Google's message", async () => {
    fake.failWithServerError = 1;
    const reply = await owner.get("/api/v1/tasks/lists");
    expect(reply.status).toBe(502);
    expect(reply.body).toEqual({ error: "google_error" });
    expect(JSON.stringify(reply.body)).not.toContain("secret upstream");
  });
});

describe("sharing: Tasks is its own module", () => {
  const q = () => `?instance=${tasksInstance}`;

  it("view grantee reads but cannot change anything (404)", async () => {
    const lists = await tasksViewer.get(`/api/v1/tasks/lists${q()}`);
    expect(lists.status).toBe(200);
    expect(lists.body.connected).toBe(true);
    expect((await tasksViewer.get(`/api/v1/tasks/lists/L1/tasks${q()}`)).status).toBe(200);
    expect((await tasksViewer.post(`/api/v1/tasks/lists/L1/tasks${q()}`, { title: "nope" })).status).toBe(404);
    expect((await tasksViewer.post(`/api/v1/tasks/lists${q()}`, { title: "nope" })).status).toBe(404);
    expect((await tasksViewer.patch(`/api/v1/tasks/lists/L1/tasks/x${q()}`, { title: "nope" })).status).toBe(404);
    expect((await tasksViewer.delete(`/api/v1/tasks/lists/L1/tasks/x${q()}`)).status).toBe(404);
  });

  it("edit grantee can create tasks in the owner's Google", async () => {
    const created = await tasksEditor.post(`/api/v1/tasks/lists/L1/tasks${q()}`, { title: "From the editor" });
    expect(created.status).toBe(201);
    expect(fake.tasks.get("L1")!.some((task) => task.title === "From the editor")).toBe(true);
  });

  it("a stranger gets 404", async () => {
    expect((await stranger.get(`/api/v1/tasks/lists${q()}`)).status).toBe(404);
    expect((await stranger.post(`/api/v1/tasks/lists/L1/tasks${q()}`, { title: "x" })).status).toBe(404);
  });

  it("a calendar share does not grant Tasks", async () => {
    expect((await calendarOnly.get(`/api/v1/tasks/lists${q()}`)).status).toBe(404);
    expect((await calendarOnly.post(`/api/v1/tasks/lists/L1/tasks${q()}`, { title: "x" })).status).toBe(404);
    // Their own tasks instance is theirs and not connected: an empty, honest answer.
    expect((await calendarOnly.get("/api/v1/tasks/lists")).body).toEqual({ connected: false, lists: [] });
  });
});

describe("Google connected before Tasks existed", () => {
  it("reports connected:false (owner and grantee alike) and refuses writes with 409", async () => {
    fake.tasksScope = false;
    try {
      expect((await owner.get("/api/v1/tasks/lists")).body).toEqual({ connected: false, lists: [] });
      expect((await tasksViewer.get(`/api/v1/tasks/lists?instance=${tasksInstance}`)).body).toEqual({ connected: false, lists: [] });
      const write = await owner.post("/api/v1/tasks/lists/L1/tasks", { title: "x" });
      expect(write.status).toBe(409);
      expect(write.body).toEqual({ error: "scope_missing" });
    } finally {
      fake.tasksScope = true;
    }
    expect((await owner.get("/api/v1/tasks/lists")).body.connected).toBe(true);
  });
});

describe("pages", () => {
  it("render: /tasks, a shared /tasks, and the calendar with the tasks side panel", async () => {
    expect((await owner.get("/tasks")).status).toBe(200);
    expect((await tasksViewer.get(`/tasks?instance=${tasksInstance}`)).status).toBe(200);
    expect((await owner.get("/calendar")).status).toBe(200);
    // Not shared with them: the 404 page.
    expect((await stranger.get(`/tasks?instance=${tasksInstance}`)).status).toBe(404);
    expect((await calendarOnly.get(`/calendar?tasksInstance=${tasksInstance}`)).status).toBe(404);
  });
});
