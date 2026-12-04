"use client";

import type { ShoppingData } from "@panel/core/shopping-store";
import type { ShoppingItemState } from "@panel/db/schema";
import { canEdit, withInstance, type InstanceView } from "@/lib/instance";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/** A check/uncheck that has not reached the server yet. */
interface PendingOp {
  id: string;
  state: ShoppingItemState;
  /** Which shared instance the item belongs to (null = own); queued ops outlive the page. */
  instance?: string | null;
}

// Pending check-offs live in localStorage, so a dead spot in the supermarket
// (or closing the tab) does not lose them. They are sent when the connection returns.
const STORAGE_KEY = "panel.shopping.pending";
const EMPTY: PendingOp[] = [];
let cache: PendingOp[] | null = null;
const listeners = new Set<() => void>();

const pendingStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get(): PendingOp[] {
    if (cache === null) {
      try {
        cache = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as PendingOp[];
      } catch {
        cache = [];
      }
    }
    return cache;
  },
  set(next: PendingOp[]) {
    cache = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage may be unavailable (private mode); the queue then lives in memory only.
    }
    listeners.forEach((listener) => listener());
  },
};

function applyPending(data: ShoppingData, pending: PendingOp[]): ShoppingData {
  if (pending.length === 0) return data;
  const states = new Map(pending.map((op) => [op.id, op.state]));
  return { ...data, items: data.items.map((item) => (states.has(item.id) ? { ...item, state: states.get(item.id)! } : item)) };
}

const RETRY_MS = 5_000;
// Other people may be editing the same list; ask again every 10 s while the tab is visible (ADR-022).
const REFRESH_MS = 10_000;

export type MutationError = "network" | "name_taken" | "failed";

export function useShopping(initial: ShoppingData, view: InstanceView) {
  const instanceId = view.instanceId;
  const [server, setServer] = useState(initial);
  const pending = useSyncExternalStore(pendingStore.subscribe, pendingStore.get, () => EMPTY);
  const flushing = useRef(false);

  const data = useMemo(() => applyPending(server, pending), [server, pending]);

  /** Sends queued check-offs one by one; stops at the first network failure. */
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (;;) {
        const op = pendingStore.get()[0];
        if (!op) break;
        let response: Response;
        try {
          response = await fetch(withInstance(`/api/v1/shopping/items/${op.id}`, op.instance ?? null), {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state: op.state }),
          });
        } catch {
          break; // offline: keep the queue and try again later
        }
        // The op is done whether it succeeded or the server rejected it (e.g. item deleted).
        const rest = pendingStore.get().filter((queued) => queued !== op);
        if (response.ok) setServer((await response.json()) as ShoppingData);
        pendingStore.set(rest);
      }
    } finally {
      flushing.current = false;
    }
  }, []);

  /** Check, uncheck, add to or remove from the list. Shows immediately, syncs in the background. */
  const setItemState = useCallback(
    (id: string, state: ShoppingItemState) => {
      pendingStore.set([...pendingStore.get().filter((op) => op.id !== id), { id, state, instance: instanceId }]);
      void flush();
    },
    [flush, instanceId],
  );

  /** Any other change. Needs a connection; returns an error code when it fails. */
  const mutate = useCallback(async (method: string, path: string, body?: unknown): Promise<MutationError | null> => {
    try {
      const response = await fetch(withInstance(`/api/v1/shopping${path}`, instanceId), {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.ok) {
        setServer((await response.json()) as ShoppingData);
        return null;
      }
      return response.status === 409 ? "name_taken" : "failed";
    } catch {
      return "network";
    }
  }, [instanceId]);

  useEffect(() => {
    const retry = setInterval(() => void flush(), RETRY_MS);
    const refresh = setInterval(() => {
      if (document.hidden || pendingStore.get().length > 0) return;
      void mutate("GET", "");
    }, REFRESH_MS);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(retry);
      clearInterval(refresh);
      window.removeEventListener("online", onOnline);
    };
  }, [flush, mutate]);

  return { data, pendingCount: pending.length, setItemState, mutate, readOnly: !canEdit(view) };
}

export type Shopping = ReturnType<typeof useShopping>;
