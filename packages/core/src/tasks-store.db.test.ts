import { randomBytes } from "node:crypto";
import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { completeAuthorization, ensureOAuthClient, getAccount, saveOAuthClient, usesServerClient } from "./calendar-store";
import { createTask, createTaskList, getTaskLists, listTasks, TasksError, updateTask } from "./tasks-store";
import { startFakeGoogle, type FakeGoogle } from "./testing/fake-google";
import { ensureInstances, ownInstance } from "./authz";
import { loadWidgetData } from "./spaces/widgets";

// Needs Postgres (TEST_DATABASE_URL); skipped otherwise. Google is a fake over HTTP.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("tasks store (fake Google, real database)", () => {
  let t: TestDatabase;
  let fake: FakeGoogle;
  const saved = { ...process.env };

  const connectedUser = async (id: string) => {
    await t.db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
    await saveOAuthClient(t.db, id, { clientId: "client-id-123", clientSecret: "client-secret-123", redirectUri: "https://panel.example/api/v1/calendar/oauth/callback" });
    await completeAuthorization(t.db, id, "good-code");
  };

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    fake = await startFakeGoogle();
    process.env.GOOGLE_API_BASE_URL = fake.url;
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${fake.url}/token`;
    process.env.GOOGLE_OAUTH_REVOKE_URL = `${fake.url}/revoke`;
    t = await createTestDatabase();
  }, 60_000);

  afterAll(async () => {
    process.env = saved;
    await fake?.close();
    await t?.drop();
  });

  beforeEach(() => {
    fake.tasksScope = true;
    fake.failWithUnauthorized = 0;
    fake.revoked = false;
    fake.requests.length = 0;
  });

  it("lists, creates and reads tasks with the owner's connection", async () => {
    await connectedUser("owner1");
    expect((await getTaskLists(t.db, "owner1")).connected).toBe(true);
    const list = await createTaskList(t.db, "owner1", "Errands");
    const task = await createTask(t.db, "owner1", list.id, { title: "Post office", due: "2026-12-20" });
    expect((await listTasks(t.db, "owner1", list.id))[0]).toMatchObject({ id: task.id, due: "2026-12-20" });
    expect((await updateTask(t.db, "owner1", list.id, task.id, { status: "completed" })).status).toBe("completed");
  });

  it("refreshes the token once when Google answers 401, then succeeds", async () => {
    await connectedUser("owner2");
    const before = fake.issued.length;
    fake.failWithUnauthorized = 1;
    expect((await getTaskLists(t.db, "owner2")).connected).toBe(true);
    // One new access token was fetched with the refresh token.
    expect(fake.issued.length).toBe(before + 1);
    expect(fake.requests.filter((request) => request === "POST /token")).toHaveLength(2);
  });

  it("marks the account needs_auth when the refresh token is rejected, and reports connected:false", async () => {
    await connectedUser("owner3");
    fake.failWithUnauthorized = 1;
    fake.revoked = true;
    expect((await getTaskLists(t.db, "owner3")).connected).toBe(false);
    expect((await getAccount(t.db, "owner3"))?.status).toBe("needs_auth");
    await expect(createTaskList(t.db, "owner3", "x")).rejects.toMatchObject({ code: "not_connected" });
  });

  it("reports connected:false for a connection granted without the Tasks scope, and refuses writes", async () => {
    await connectedUser("owner4");
    fake.tasksScope = false;
    expect(await getTaskLists(t.db, "owner4")).toEqual({ connected: false, lists: [] });
    const error = await createTaskList(t.db, "owner4", "x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TasksError);
    expect((error as TasksError).code).toBe("scope_missing");
    // The connection itself is fine (the calendar keeps working).
    expect((await getAccount(t.db, "owner4"))?.status).toBe("connected");
  });

  it("is not connected without a Google connection", async () => {
    await t.db.insert(schema.user).values({ id: "nobody", name: "nobody", email: "nobody@example.test" });
    expect(await getTaskLists(t.db, "nobody")).toEqual({ connected: false, lists: [] });
    await expect(listTasks(t.db, "nobody", "L1")).rejects.toMatchObject({ code: "not_connected" });
  });

  it("maps a missing list to not_found", async () => {
    await connectedUser("owner5");
    await expect(listTasks(t.db, "owner5", "missing")).rejects.toMatchObject({ code: "not_found" });
  });

  it("uses the server-level client for a user without their own, and never stores its secret", async () => {
    await t.db.insert(schema.user).values({ id: "serveruser", name: "s", email: "s@example.test" });
    process.env.PANEL_URL = "http://192.0.2.10:3080";
    process.env.PANEL_TRUSTED_ORIGINS = "https://box.tail1234.ts.net:8443";
    delete process.env.BETTER_AUTH_URL;
    // No env client yet: nothing to start with.
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(await ensureOAuthClient(t.db, "serveruser")).toBeNull();

    process.env.GOOGLE_CLIENT_ID = "server-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "server-client-secret";
    const client = await ensureOAuthClient(t.db, "serveruser");
    expect(client).toEqual({ clientId: "server-client-id", clientSecret: "server-client-secret", redirectUri: "https://box.tail1234.ts.net:8443/api/v1/calendar/oauth/callback" });
    const account = await getAccount(t.db, "serveruser");
    expect(usesServerClient(account!)).toBe(true);
    expect(JSON.stringify(account)).not.toContain("server-client-secret");

    await completeAuthorization(t.db, "serveruser", "good-code");
    expect((await getTaskLists(t.db, "serveruser")).connected).toBe(true);
  });

  it("keeps a user's own stored client when the server client exists", async () => {
    await t.db.insert(schema.user).values({ id: "ownclient", name: "o", email: "o@example.test" });
    await saveOAuthClient(t.db, "ownclient", { clientId: "my-own-client-id", clientSecret: "my-own-secret-1", redirectUri: "https://mine.example/api/v1/calendar/oauth/callback" });
    process.env.GOOGLE_CLIENT_ID = "server-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "server-client-secret";
    expect(await ensureOAuthClient(t.db, "ownclient")).toEqual({ clientId: "my-own-client-id", clientSecret: "my-own-secret-1", redirectUri: "https://mine.example/api/v1/calendar/oauth/callback" });
    expect(usesServerClient((await getAccount(t.db, "ownclient"))!)).toBe(false);
    await t.db.delete(schema.calendarAccounts).where(eq(schema.calendarAccounts.userId, "ownclient"));
  });
  it("feeds the tasks.list space widget: default list, chosen list, shared view, missing list", async () => {
    await connectedUser("wowner");
    await t.db.insert(schema.user).values({ id: "wviewer", name: "wviewer", email: "wviewer@example.test" });
    await ensureInstances(t.db, "wowner");
    await ensureInstances(t.db, "wviewer");
    const first = await createTaskList(t.db, "wowner", "Home");
    const second = await createTaskList(t.db, "wowner", "Work");
    await createTask(t.db, "wowner", second.id, { title: "Report" });
    const instanceId = (await ownInstance(t.db, "wowner", "tasks")).instanceId;
    const block = (config: Record<string, unknown>) => ({ id: "t", type: "tasks.list", grid: { x: 0, y: 0, w: 4, h: 2 }, source: { instanceId }, config });
    const owner = { id: "wowner", role: "member" as const };

    const lists = (await getTaskLists(t.db, "wowner")).lists;
    const byDefault = await loadWidgetData(t.db, owner, block({}));
    expect(byDefault).toMatchObject({ type: "tasks.list", permission: "owner", data: { list: { id: lists[0]?.id } } });

    const chosen = await loadWidgetData(t.db, owner, block({ taskListId: second.id }));
    expect(chosen).toMatchObject({ data: { list: { id: second.id, title: "Work" }, tasks: [{ title: "Report" }] } });

    // Not shared yet → no access; shared for viewing → data with permission "view".
    const viewer = { id: "wviewer", role: "member" as const };
    expect(await loadWidgetData(t.db, viewer, block({ taskListId: second.id }))).toEqual({ type: "tasks.list", error: "not_found" });
    await t.db.insert(schema.shares).values({ instanceId, granteeId: "wviewer", permission: "view" });
    expect(await loadWidgetData(t.db, viewer, block({ taskListId: second.id }))).toMatchObject({ permission: "view", data: { tasks: [{ title: "Report" }] } });

    // A list that no longer exists → not_found; Tasks scope missing → unavailable.
    expect(await loadWidgetData(t.db, owner, block({ taskListId: "gone" }))).toEqual({ type: "tasks.list", error: "not_found" });
    fake.tasksScope = false;
    expect(await loadWidgetData(t.db, owner, block({}))).toEqual({ type: "tasks.list", error: "unavailable" });
    expect(first.id).toBeTruthy();
  });
});
