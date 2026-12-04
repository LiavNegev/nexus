/**
 * Google Tasks for a panel user. There is no local copy and no table: the tasks instance's
 * owner's Google connection (their calendar_accounts row) provides the tokens, so Tasks can
 * be shared without sharing the Calendar. Every function takes the OWNER's user id
 * (authz's `ownerId`).
 */
import type { Database } from "@panel/db";
import { CalendarWriteError, withGoogleToken } from "./calendar-store";
import { GoogleError } from "./google-calendar";
import {
  createTaskList as googleCreateList,
  deleteTask as googleDeleteTask,
  deleteTaskList as googleDeleteList,
  getTask,
  insertTask,
  isNotFound,
  listTaskLists as googleListLists,
  listTasks as googleListTasks,
  moveTask,
  moveTaskToList,
  patchTask,
  renameTaskList as googleRenameList,
  type TaskChanges,
  type TaskInput,
  type TaskListView,
  type TaskStatus,
  type TaskView,
} from "./google-tasks";

export type { TaskListView, TaskView };

/**
 * not_found: the list or task does not exist (for this owner).
 * not_connected: the owner has not connected Google, or has to connect again.
 * scope_missing: the owner connected before Tasks existed; they must reconnect once.
 */
export class TasksError extends Error {
  constructor(readonly code: "not_found" | "not_connected" | "scope_missing") {
    super(code);
  }
}

/** Runs a Google call with the owner's token and turns the known failures into TasksError. */
async function run<T>(db: Database, ownerId: string, call: (token: string) => Promise<T>): Promise<T> {
  try {
    return await withGoogleToken(db, ownerId, call);
  } catch (error) {
    if (error instanceof CalendarWriteError) throw new TasksError("not_connected");
    if (error instanceof GoogleError) {
      if (error.scopeInsufficient) throw new TasksError("scope_missing");
      if (isNotFound(error)) throw new TasksError("not_found");
      if (error.needsReauth) throw new TasksError("not_connected");
    }
    throw error;
  }
}

export interface TaskListsState {
  /** False until the owner has connected Google with the Tasks scope. */
  connected: boolean;
  lists: TaskListView[];
}

/** `items` = the list ids the caller may see (item-level shares, ADR-022); null/omitted = all. */
export async function getTaskLists(db: Database, ownerId: string, items: ReadonlySet<string> | null = null): Promise<TaskListsState> {
  try {
    const lists = await run(db, ownerId, googleListLists);
    return { connected: true, lists: items === null ? lists : lists.filter((l) => items.has(l.id)) };
  } catch (error) {
    if (error instanceof TasksError && (error.code === "not_connected" || error.code === "scope_missing")) return { connected: false, lists: [] };
    throw error;
  }
}

export const createTaskList = (db: Database, ownerId: string, title: string) => run(db, ownerId, (token) => googleCreateList(token, title));
export const renameTaskList = (db: Database, ownerId: string, listId: string, title: string) => run(db, ownerId, (token) => googleRenameList(token, listId, title));
export const deleteTaskList = (db: Database, ownerId: string, listId: string) => run(db, ownerId, (token) => googleDeleteList(token, listId));

export const listTasks = (db: Database, ownerId: string, listId: string, options: { showCompleted?: boolean } = {}) =>
  run(db, ownerId, (token) => googleListTasks(token, listId, options));

export const createTask = (db: Database, ownerId: string, listId: string, input: TaskInput & { parentId?: string | null }) =>
  run(db, ownerId, (token) => insertTask(token, listId, input, { parentId: input.parentId }));

export interface TaskPatchInput extends TaskChanges {
  /** Move to another list (copy + delete, new id; see moveTaskToList). */
  moveToListId?: string;
  /** Reorder: place after this task; null = first. Same parent as the task is kept. */
  previousTaskId?: string | null;
}

export async function updateTask(db: Database, ownerId: string, listId: string, taskId: string, patch: TaskPatchInput): Promise<TaskView> {
  const { moveToListId, previousTaskId, ...changes } = patch;
  return run(db, ownerId, async (token) => {
    let task = Object.keys(changes).length ? await patchTask(token, listId, taskId, changes) : await getTask(token, listId, taskId);
    if (moveToListId && moveToListId !== listId) {
      return moveTaskToList(token, { listId, task }, moveToListId, previousTaskId);
    }
    if (previousTaskId !== undefined) {
      // tasks.move without `parent` would make a subtask top-level; keep its parent.
      task = await moveTask(token, listId, taskId, { parentId: task.parentId, previousId: previousTaskId });
    }
    return task;
  });
}

export const deleteTask = (db: Database, ownerId: string, listId: string, taskId: string) => run(db, ownerId, (token) => googleDeleteTask(token, listId, taskId));

export type { TaskStatus };
