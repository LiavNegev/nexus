"use client";

import type { TaskListView, TaskView } from "@panel/core/google-tasks";
import { useCallback, useEffect, useRef, useState } from "react";
import { withInstance } from "@/lib/instance";

export type TasksError = "not_connected" | "scope_missing" | "not_found" | "google_error" | "invalid_body" | "failed" | "network";

type Reply<T> = { ok: true; data: T } | { ok: false; error: TasksError };

/** One call to /api/v1/tasks. `instanceId` null = the viewer's own tasks. */
export async function callTasks<T = unknown>(instanceId: string | null, method: string, path: string, body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(withInstance(`/api/v1/tasks${path}`, instanceId), {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const json = (await response.json().catch(() => ({}))) as { error?: TasksError };
      return { ok: false, error: json.error ?? "failed" };
    }
    return { ok: true, data: (response.status === 204 ? null : await response.json()) as T };
  } catch {
    return { ok: false, error: "network" };
  }
}

// Shared lists change under other people's hands, so the open page asks again every 10 s while the tab is visible (ADR-022).
const REFRESH_MS = 10_000;

/** Task lists and the tasks of the selected list, refreshed every minute while the tab is visible. */
export function useTasks(instanceId: string | null, showCompleted: boolean, initialListId?: string) {
  const [lists, setLists] = useState<TaskListView[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [listId, setListId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<{ listId: string; showCompleted: boolean; items: TaskView[] } | null>(null);
  const [error, setError] = useState<TasksError | null>(null);
  const latest = useRef({ listId, showCompleted });
  useEffect(() => {
    latest.current = { listId, showCompleted };
  });

  const loadLists = useCallback(async () => {
    const reply = await callTasks<{ connected: boolean; lists: TaskListView[] }>(instanceId, "GET", "/lists");
    if (!reply.ok) {
      setError(reply.error);
      setLists((previous) => previous ?? []);
      return;
    }
    setConnected(reply.data.connected);
    setLists(reply.data.lists);
    setListId((current) => (current && reply.data.lists.some((list) => list.id === current) ? current : (reply.data.lists.find((list) => list.id === initialListId)?.id ?? reply.data.lists[0]?.id ?? null)));
  }, [instanceId, initialListId]);

  const loadTasks = useCallback(async () => {
    const { listId: id, showCompleted: completed } = latest.current;
    if (!id) return;
    const reply = await callTasks<{ tasks: TaskView[] }>(instanceId, "GET", `/lists/${encodeURIComponent(id)}/tasks?showCompleted=${completed}`);
    // An answer for a list or filter the user has already left is dropped.
    if (latest.current.listId !== id || latest.current.showCompleted !== completed) return;
    if (reply.ok) setTasks({ listId: id, showCompleted: completed, items: reply.data.tasks });
    else setError(reply.error);
  }, [instanceId]);

  useEffect(() => {
    const first = setTimeout(() => void loadLists(), 0);
    const timer = setInterval(() => {
      if (!document.hidden) void loadLists();
    }, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [loadLists]);

  useEffect(() => {
    if (!listId || !connected) return;
    const first = setTimeout(() => void loadTasks(), 0);
    const timer = setInterval(() => {
      if (!document.hidden) void loadTasks();
    }, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [listId, showCompleted, connected, loadTasks]);

  return {
    lists,
    connected,
    listId,
    selectList: setListId,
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
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      const lists = await callTasks<{ connected: boolean; lists: TaskListView[] }>(null, "GET", "/lists");
      if (!lists.ok || !lists.data.connected) return;
      const all = await Promise.all(lists.data.lists.map((list) => callTasks<{ tasks: TaskView[] }>(null, "GET", `/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=false`)));
      if (cancelled) return;
      setDue(all.flatMap((reply) => (reply.ok ? reply.data.tasks : [])).filter((task) => task.due !== null && task.status === "needsAction"));
    };
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [enabled]);
  return enabled ? due : [];
}
