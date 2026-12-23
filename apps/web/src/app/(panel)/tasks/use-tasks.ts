"use client";

import type { TaskListView, TaskView } from "@panel/core/google-tasks";
import { useCallback, useEffect, useRef, useState } from "react";
import { dropUrlChoice } from "@/components/use-remembered";
import { withInstance } from "@/lib/instance";
import { readView, writeView } from "@/lib/view-state";

export type TasksError = "not_connected" | "scope_missing" | "not_found" | "google_error" | "invalid_body" | "failed" | "network" | "timeout" | "rate_limited";

// Codes the panel has a message for; anything else the server sends shows the generic "failed".
const KNOWN: ReadonlySet<string> = new Set<TasksError>(["not_connected", "scope_missing", "not_found", "google_error", "invalid_body", "failed", "network", "timeout", "rate_limited"]);

type Reply<T> = { ok: true; data: T } | { ok: false; error: TasksError };

const REQUEST_TIMEOUT_MS = 15_000;

/** One call to /api/v1/tasks. `instanceId` null = the viewer's own tasks. */
export async function callTasks<T = unknown>(instanceId: string | null, method: string, path: string, body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(withInstance(`/api/v1/tasks${path}`, instanceId), {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Without a deadline a stuck request leaves the panel on "loading" for good.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const json = (await response.json().catch(() => ({}))) as { error?: TasksError };
      return { ok: false, error: json.error && KNOWN.has(json.error) ? json.error : "failed" };
    }
    return { ok: true, data: (response.status === 204 ? null : await response.json()) as T };
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network" };
  }
}

// Shared lists change under other people's hands (ADR-022), so the open page asks again while the
// tab is visible. The server caches Google's answer for ~30 s, so asking faster would not show more
// and every call that misses the cache is one of Google's quota-limited requests.
const REFRESH_MS = 30_000;
// The calendar's due-date chips read every list; that is the most expensive poll, so it is the slowest.
const DUE_REFRESH_MS = 60_000;

/** Runs `run` now, every `ms` while the tab is visible, and again when the tab becomes visible. */
function usePolling(run: () => void, ms: number, enabled: boolean, restartKey = "") {
  // The latest `run` is read through a ref: callers pass inline functions, and restarting the
  // effect on every render would start a new load on every render (each load renders again),
  // which floods the API until the rate limiter answers 429.
  const latestRun = useRef(run);
  useEffect(() => {
    latestRun.current = run;
  });
  useEffect(() => {
    if (!enabled) return;
    const tick = () => latestRun.current();
    const first = setTimeout(tick, 0);
    const timer = setInterval(() => {
      if (!document.hidden) tick();
    }, ms);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // restartKey: a different list or filter starts a fresh load at once.
  }, [ms, enabled, restartKey]);
}

/** The first wanted list that still exists (a link's, then the last one open), else the first list. */
export function openList(lists: readonly TaskListView[], wanted: readonly (string | null | undefined)[]): string | null {
  return wanted.find((id) => id && lists.some((list) => list.id === id)) ?? lists[0]?.id ?? null;
}

/** Task lists and the tasks of the selected list, refreshed while the tab is visible. */
export function useTasks(instanceId: string | null, showCompleted: boolean, initialListId?: string) {
  const listKey = `tasks.list.${instanceId ?? "own"}`;
  const [lists, setLists] = useState<TaskListView[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [listId, setListId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<{ listId: string; showCompleted: boolean; items: TaskView[] } | null>(null);
  const [error, setError] = useState<TasksError | null>(null);
  const latest = useRef({ listId, showCompleted });
  useEffect(() => {
    latest.current = { listId, showCompleted };
  });
  // True while the last load failed, so a later good load can clear that error (but never a failed edit's).
  const loadFailed = useRef(false);
  const loadOk = useCallback(() => {
    if (loadFailed.current) {
      loadFailed.current = false;
      setError(null);
    }
  }, []);

  const loadLists = useCallback(async () => {
    const reply = await callTasks<{ connected: boolean; lists: TaskListView[] }>(instanceId, "GET", "/lists");
    if (!reply.ok) {
      // lists stays null when nothing was ever loaded: that is "failed", not "no lists".
      loadFailed.current = true;
      setError(reply.error);
      return;
    }
    loadOk();
    setConnected(reply.data.connected);
    setLists(reply.data.lists);
    setListId((current) => (current && reply.data.lists.some((list) => list.id === current) ? current : openList(reply.data.lists, [initialListId, readView(listKey)])));
  }, [instanceId, initialListId, listKey, loadOk]);

  /** The user opens a list: it is the one shown on the next visit too. */
  const selectList = useCallback(
    (id: string) => {
      setListId(id);
      writeView(listKey, id);
      dropUrlChoice("list");
    },
    [listKey],
  );

  const loadTasks = useCallback(async () => {
    const { listId: id, showCompleted: completed } = latest.current;
    if (!id) return;
    const reply = await callTasks<{ tasks: TaskView[] }>(instanceId, "GET", `/lists/${encodeURIComponent(id)}/tasks?showCompleted=${completed}`);
    // An answer for a list or filter the user has already left is dropped.
    if (latest.current.listId !== id || latest.current.showCompleted !== completed) return;
    if (reply.ok) {
      loadOk();
      setTasks({ listId: id, showCompleted: completed, items: reply.data.tasks });
    } else {
      loadFailed.current = true;
      setError(reply.error);
    }
  }, [instanceId, loadOk]);

  usePolling(() => void loadLists(), REFRESH_MS, true, `${instanceId}:${initialListId}`);
  const pollTasks = useCallback(() => void loadTasks(), [loadTasks]);
  usePolling(pollTasks, REFRESH_MS, Boolean(listId) && connected, `${instanceId}:${listId}:${showCompleted}`);

  return {
    lists,
    connected,
    listId,
    selectList,
    // Tasks of another list or filter are not shown while the new ones load.
    tasks: tasks && tasks.listId === listId && tasks.showCompleted === showCompleted ? tasks.items : null,
    setTasks: (update: (items: TaskView[]) => TaskView[]) => setTasks((current) => (current ? { ...current, items: update(current.items) } : current)),
    error,
    setError,
    loadLists,
    loadTasks,
  };
}

/** Open tasks with a due date from every list, for the calendar (the viewer's own tasks only). */
export function useDueTasks(enabled: boolean): TaskView[] {
  const [due, setDue] = useState<TaskView[]>([]);
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, [enabled]);
  const load = useCallback(async () => {
    const lists = await callTasks<{ connected: boolean; lists: TaskListView[] }>(null, "GET", "/lists");
    if (!lists.ok || !lists.data.connected) return;
    const all = await Promise.all(lists.data.lists.map((list) => callTasks<{ tasks: TaskView[] }>(null, "GET", `/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=false`)));
    // A list that failed to load must not wipe the chips it showed before: keep the old ones then.
    if (cancelled.current || all.some((reply) => !reply.ok)) return;
    setDue(all.flatMap((reply) => (reply.ok ? reply.data.tasks : [])).filter((task) => task.due !== null && task.status === "needsAction"));
  }, []);
  usePolling(() => void load(), DUE_REFRESH_MS, enabled);
  return enabled ? due : [];
}
