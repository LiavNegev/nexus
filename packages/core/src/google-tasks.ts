/**
 * Google Tasks over plain HTTPS, and the mapping to the panel's TaskList / Task shapes
 * (contracts/openapi.yaml). Tokens come from the caller; see tasks-store.ts.
 */
import { GoogleError, googleApi, googleApiBase } from "./google-calendar";

const api = <T>(accessToken: string, path: string, init?: { method?: string; body?: unknown }) =>
  googleApi<T>(`${googleApiBase()}/tasks/v1`, accessToken, path, init);

const enc = encodeURIComponent;

// ----- shapes -----

export interface GoogleTaskList {
  id: string;
  title?: string;
  updated?: string;
}

export interface GoogleTask {
  id: string;
  title?: string;
  notes?: string;
  status?: "needsAction" | "completed";
  /** RFC 3339 at midnight UTC: Google keeps the date only and ignores the time. */
  due?: string;
  completed?: string;
  parent?: string;
  position?: string;
  deleted?: boolean;
}

export interface TaskListView {
  id: string;
  title: string;
  updatedAt: string;
}

export type TaskStatus = "needsAction" | "completed";

export interface TaskView {
  id: string;
  listId: string;
  title: string;
  notes: string | null;
  status: TaskStatus;
  /** YYYY-MM-DD */
  due: string | null;
  completedAt: string | null;
  parentId: string | null;
  position: string;
}

// ----- mapping -----

/** "2026-12-05T00:00:00.000Z" -> "2026-12-05". The time part is meaningless in Google Tasks. */
export function dueFromGoogle(due: string | undefined | null): string | null {
  const match = due ? /^(\d{4}-\d{2}-\d{2})/.exec(due) : null;
  return match ? match[1]! : null;
}

/** "2026-12-05" -> "2026-12-05T00:00:00.000Z". */
export function dueToGoogle(date: string): string {
  return `${date}T00:00:00.000Z`;
}

export function toTaskList(list: GoogleTaskList): TaskListView {
  return { id: list.id, title: list.title ?? "", updatedAt: list.updated ?? new Date(0).toISOString() };
}

export function toTask(listId: string, task: GoogleTask): TaskView {
  const completed = task.status === "completed";
  return {
    id: task.id,
    listId,
    title: task.title ?? "",
    notes: task.notes ? task.notes : null,
    status: completed ? "completed" : "needsAction",
    due: dueFromGoogle(task.due),
    completedAt: completed && task.completed ? task.completed : null,
    parentId: task.parent ?? null,
    position: task.position ?? "",
  };
}

export interface TaskInput {
  title: string;
  notes?: string | null;
  due?: string | null;
}

/** Request body for tasks.insert. Empty fields are left out (Google rejects null on insert). */
export function toGoogleInsert(input: TaskInput): Record<string, unknown> {
  return {
    title: input.title,
    ...(input.notes ? { notes: input.notes } : {}),
    ...(input.due ? { due: dueToGoogle(input.due) } : {}),
  };
}

export interface TaskChanges {
  title?: string;
  notes?: string | null;
  due?: string | null;
  status?: TaskStatus;
}

/**
 * Request body for tasks.patch. Only the given fields are sent; null clears notes and due.
 * Completing sets `completed` (Google would too); reopening clears it, or the task would
 * come back as "needsAction" but still carry a completion time.
 */
export function toGooglePatch(changes: TaskChanges, now = new Date()): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (changes.title !== undefined) body.title = changes.title;
  if (changes.notes !== undefined) body.notes = changes.notes;
  if (changes.due !== undefined) body.due = changes.due === null ? null : dueToGoogle(changes.due);
  if (changes.status === "completed") {
    body.status = "completed";
    body.completed = now.toISOString();
  } else if (changes.status === "needsAction") {
    body.status = "needsAction";
    body.completed = null;
  }
  return body;
}

// ----- task lists -----

async function paged<T>(path: string, accessToken: string, query: URLSearchParams): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    const page = new URLSearchParams(query);
    if (pageToken) page.set("pageToken", pageToken);
    const result = await api<{ items?: T[]; nextPageToken?: string }>(accessToken, `${path}?${page}`);
    items.push(...(result.items ?? []));
    pageToken = result.nextPageToken;
  } while (pageToken);
  return items;
}

export async function listTaskLists(accessToken: string): Promise<TaskListView[]> {
  return (await paged<GoogleTaskList>("/users/@me/lists", accessToken, new URLSearchParams({ maxResults: "100" }))).map(toTaskList);
}

export async function createTaskList(accessToken: string, title: string): Promise<TaskListView> {
  return toTaskList(await api<GoogleTaskList>(accessToken, "/users/@me/lists", { method: "POST", body: { title } }));
}

export async function renameTaskList(accessToken: string, listId: string, title: string): Promise<TaskListView> {
  return toTaskList(await api<GoogleTaskList>(accessToken, `/users/@me/lists/${enc(listId)}`, { method: "PATCH", body: { title } }));
}

export async function deleteTaskList(accessToken: string, listId: string): Promise<void> {
  await api<void>(accessToken, `/users/@me/lists/${enc(listId)}`, { method: "DELETE" });
}

// ----- tasks -----

/**
 * Tasks of a list in Google's order (by position, subtasks after their parent), following
 * every page. Google hides completed tasks that were finished in another client unless
 * showHidden is set too, so both flags go together.
 */
export async function listTasks(accessToken: string, listId: string, options: { showCompleted?: boolean } = {}): Promise<TaskView[]> {
  const showCompleted = options.showCompleted === true;
  const query = new URLSearchParams({
    maxResults: "100",
    showCompleted: String(showCompleted),
    showHidden: String(showCompleted),
    showDeleted: "false",
  });
  const tasks = await paged<GoogleTask>(`/lists/${enc(listId)}/tasks`, accessToken, query);
  return tasks.filter((task) => !task.deleted).map((task) => toTask(listId, task));
}

export async function getTask(accessToken: string, listId: string, taskId: string): Promise<TaskView> {
  return toTask(listId, await api<GoogleTask>(accessToken, `/lists/${enc(listId)}/tasks/${enc(taskId)}`));
}

export async function insertTask(accessToken: string, listId: string, input: TaskInput, options: { parentId?: string | null; previousId?: string | null } = {}): Promise<TaskView> {
  const query = new URLSearchParams();
  if (options.parentId) query.set("parent", options.parentId);
  if (options.previousId) query.set("previous", options.previousId);
  const suffix = query.size ? `?${query}` : "";
  return toTask(listId, await api<GoogleTask>(accessToken, `/lists/${enc(listId)}/tasks${suffix}`, { method: "POST", body: toGoogleInsert(input) }));
}

export async function patchTask(accessToken: string, listId: string, taskId: string, changes: TaskChanges): Promise<TaskView> {
  return toTask(listId, await api<GoogleTask>(accessToken, `/lists/${enc(listId)}/tasks/${enc(taskId)}`, { method: "PATCH", body: toGooglePatch(changes) }));
}

/**
 * Moves a task inside its list (tasks.move): under `parentId` (null = top level) and after
 * `previousId` (null = first among its siblings). Google can only move within one list.
 */
export async function moveTask(accessToken: string, listId: string, taskId: string, target: { parentId?: string | null; previousId?: string | null }): Promise<TaskView> {
  const query = new URLSearchParams();
  if (target.parentId) query.set("parent", target.parentId);
  if (target.previousId) query.set("previous", target.previousId);
  const suffix = query.size ? `?${query}` : "";
  return toTask(listId, await api<GoogleTask>(accessToken, `/lists/${enc(listId)}/tasks/${enc(taskId)}/move${suffix}`, { method: "POST" }));
}

export async function deleteTask(accessToken: string, listId: string, taskId: string): Promise<void> {
  await api<void>(accessToken, `/lists/${enc(listId)}/tasks/${enc(taskId)}`, { method: "DELETE" });
}

/**
 * Moves a task to another list. Google has no such call, so it is a copy followed by a
 * delete: the task gets a NEW id in the destination, subtasks are not carried along, and
 * if the delete fails the task exists in both lists (the error is thrown to the caller).
 * Status, completion time, title, notes and due date are kept.
 */
export async function moveTaskToList(accessToken: string, from: { listId: string; task: TaskView }, toListId: string, previousId?: string | null): Promise<TaskView> {
  const { task } = from;
  const created = await insertTask(accessToken, toListId, task, { previousId });
  const finished =
    task.status === "completed"
      ? await patchTask(accessToken, toListId, created.id, { status: "completed" })
      : created;
  await deleteTask(accessToken, from.listId, task.id);
  return finished;
}

/** Google answers 404 for a list or task that does not exist (or is not yours). */
export function isNotFound(error: unknown): boolean {
  return error instanceof GoogleError && (error.status === 404 || error.status === 410);
}
