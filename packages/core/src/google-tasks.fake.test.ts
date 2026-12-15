import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GoogleError } from "./google-calendar";
import { createTaskList, deleteTask, deleteTaskList, getTask, insertTask, listTaskLists, listTasks, moveTask, moveTaskToList, patchTask, renameTaskList } from "./google-tasks";
import { startFakeGoogle, type FakeGoogle } from "./testing/fake-google";

// The Tasks client against a fake Google over real HTTP (no network, no credentials).
let fake: FakeGoogle;
const TOKEN = "access-test";

beforeAll(async () => {
  fake = await startFakeGoogle();
  process.env.GOOGLE_API_BASE_URL = fake.url;
});
afterAll(async () => {
  delete process.env.GOOGLE_API_BASE_URL;
  await fake.close();
});
beforeEach(() => {
  fake.issued.push(TOKEN);
  fake.lists = [{ id: "L1", title: "My tasks", updated: "2026-12-01T00:00:00.000Z" }];
  fake.tasks = new Map([["L1", []]]);
  fake.requests.length = 0;
  fake.pageCap = 100;
  fake.tasksScope = true;
});

describe("task lists", () => {
  it("creates, renames, lists and deletes", async () => {
    const created = await createTaskList(TOKEN, "Groceries");
    expect(created.title).toBe("Groceries");
    expect((await renameTaskList(TOKEN, created.id, "Food")).title).toBe("Food");
    expect((await listTaskLists(TOKEN)).map((list) => list.title)).toEqual(["My tasks", "Food"]);
    await deleteTaskList(TOKEN, created.id);
    expect((await listTaskLists(TOKEN)).map((list) => list.id)).toEqual(["L1"]);
  });

  it("follows nextPageToken to the end", async () => {
    fake.pageCap = 2;
    for (let i = 0; i < 4; i++) await createTaskList(TOKEN, `List ${i}`);
    fake.requests.length = 0;
    expect(await listTaskLists(TOKEN)).toHaveLength(5);
    expect(fake.requests.filter((request) => request.includes("/lists"))).toHaveLength(3);
  });

  it("maps a missing list to a 404 GoogleError", async () => {
    await expect(renameTaskList(TOKEN, "nope", "x")).rejects.toMatchObject({ status: 404 });
  });
});

describe("tasks", () => {
  it("inserts with notes and a due date, and reads them back as a date", async () => {
    const task = await insertTask(TOKEN, "L1", { title: "Pay bill", notes: "online", due: "2026-12-10" });
    expect(task).toMatchObject({ listId: "L1", title: "Pay bill", notes: "online", due: "2026-12-10", status: "needsAction", parentId: null });
    expect(fake.tasks.get("L1")![0]!.due).toBe("2026-12-10T00:00:00.000Z");
  });

  it("inserts a subtask under a parent", async () => {
    const parent = await insertTask(TOKEN, "L1", { title: "Trip" });
    const child = await insertTask(TOKEN, "L1", { title: "Book flight" }, { parentId: parent.id });
    expect(child.parentId).toBe(parent.id);
    expect(fake.requests.some((request) => request.includes(`parent=${parent.id}`))).toBe(true);
  });

  it("lists subtasks directly under their parent, whatever order Google replies in", async () => {
    const songs = await insertTask(TOKEN, "L1", { title: "Song" });
    const movies = await insertTask(TOKEN, "L1", { title: "Movies" }, { previousId: songs.id });
    const first = await insertTask(TOKEN, "L1", { title: "Song 1" }, { parentId: songs.id });
    await insertTask(TOKEN, "L1", { title: "Song 2" }, { parentId: songs.id, previousId: first.id });
    expect((await listTasks(TOKEN, "L1")).map((task) => task.title)).toEqual(["Song", "Song 1", "Song 2", "Movies"]);
    expect(movies.parentId).toBeNull();
  });

  it("patches title, notes and due, and clears them with null", async () => {
    const task = await insertTask(TOKEN, "L1", { title: "A", notes: "n", due: "2026-12-10" });
    const changed = await patchTask(TOKEN, "L1", task.id, { title: "B", due: "2026-12-11" });
    expect(changed).toMatchObject({ title: "B", notes: "n", due: "2026-12-11" });
    const cleared = await patchTask(TOKEN, "L1", task.id, { notes: null, due: null });
    expect(cleared).toMatchObject({ notes: null, due: null });
  });

  it("completes and reopens", async () => {
    const task = await insertTask(TOKEN, "L1", { title: "A" });
    const done = await patchTask(TOKEN, "L1", task.id, { status: "completed" });
    expect(done.status).toBe("completed");
    expect(done.completedAt).not.toBeNull();
    const open = await patchTask(TOKEN, "L1", task.id, { status: "needsAction" });
    expect(open).toMatchObject({ status: "needsAction", completedAt: null });
  });

  it("hides completed tasks unless asked, and pages through everything", async () => {
    fake.pageCap = 2;
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await insertTask(TOKEN, "L1", { title: `T${i}` })).id);
    await patchTask(TOKEN, "L1", ids[0]!, { status: "completed" });
    expect(await listTasks(TOKEN, "L1")).toHaveLength(4);
    const all = await listTasks(TOKEN, "L1", { showCompleted: true });
    expect(all).toHaveLength(5);
    expect(fake.requests.some((request) => request.includes("showCompleted=true") && request.includes("showHidden=true"))).toBe(true);
  });

  it("moves within a list: after another task, or to the top", async () => {
    const a = await insertTask(TOKEN, "L1", { title: "A" });
    const b = await insertTask(TOKEN, "L1", { title: "B" }, { previousId: a.id });
    const c = await insertTask(TOKEN, "L1", { title: "C" }, { previousId: b.id });
    expect((await listTasks(TOKEN, "L1")).map((task) => task.title)).toEqual(["A", "B", "C"]);
    await moveTask(TOKEN, "L1", c.id, { previousId: a.id });
    expect((await listTasks(TOKEN, "L1")).map((task) => task.title)).toEqual(["A", "C", "B"]);
    await moveTask(TOKEN, "L1", b.id, { previousId: null });
    expect((await listTasks(TOKEN, "L1")).map((task) => task.title)).toEqual(["B", "A", "C"]);
  });

  it("moves to another list as insert + delete (new id)", async () => {
    const other = await createTaskList(TOKEN, "Other");
    const task = await insertTask(TOKEN, "L1", { title: "Move me", notes: "n", due: "2026-12-12" });
    const moved = await moveTaskToList(TOKEN, { listId: "L1", task }, other.id);
    expect(moved).toMatchObject({ listId: other.id, title: "Move me", notes: "n", due: "2026-12-12" });
    expect(moved.id).not.toBe(task.id);
    expect(await listTasks(TOKEN, "L1")).toHaveLength(0);
    expect(await listTasks(TOKEN, other.id)).toHaveLength(1);
  });

  it("keeps a completed task completed when it moves", async () => {
    const other = await createTaskList(TOKEN, "Other");
    const task = await patchTask(TOKEN, "L1", (await insertTask(TOKEN, "L1", { title: "Done" })).id, { status: "completed" });
    const moved = await moveTaskToList(TOKEN, { listId: "L1", task }, other.id);
    expect(moved.status).toBe("completed");
  });

  it("deletes, and a missing task is a 404", async () => {
    const task = await insertTask(TOKEN, "L1", { title: "A" });
    await deleteTask(TOKEN, "L1", task.id);
    await expect(getTask(TOKEN, "L1", task.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("errors", () => {
  it("reports a missing scope as scopeInsufficient and keeps Google's text out of the way", async () => {
    fake.tasksScope = false;
    const error = await listTaskLists(TOKEN).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(GoogleError);
    expect((error as GoogleError).scopeInsufficient).toBe(true);
  });
});
