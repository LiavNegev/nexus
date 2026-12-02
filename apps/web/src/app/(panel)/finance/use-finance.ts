"use client";

import type { NetWorthPoint } from "@panel/core/finance";
import type { TransactionView } from "@panel/core/finance-store";
import { useCallback, useEffect, useState } from "react";
import type { FinanceState } from "@/lib/finance-api";
import { withInstance } from "@/lib/instance";

const IDLE_REFRESH_MS = 30_000;
// While a sync is running, check often so the result shows up as soon as it lands.
const ACTIVE_REFRESH_MS = 4_000;

export type FinanceError = "network" | "failed";

export function useFinance(initial: FinanceState, instanceId: string | null) {
  const [state, setState] = useState(initial);
  const active = state.connections.some((c) => c.status === "queued" || c.status === "syncing");

  /** Any change goes through here; every finance endpoint answers with the fresh state. */
  const request = useCallback(async (method: string, path: string, body?: unknown): Promise<FinanceError | null> => {
    try {
      const response = await fetch(withInstance(`/api/v1/finance${path}`, instanceId), {
        method,
        cache: "no-store",
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) return "failed";
      setState((await response.json()) as FinanceState);
      return null;
    } catch {
      return "network";
    }
  }, [instanceId]);

  useEffect(() => {
    const timer = setInterval(
      () => {
        if (!document.hidden) void request("GET", "");
      },
      active ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [active, request]);

  return { state, request, active, instanceId };
}

export type Finance = ReturnType<typeof useFinance>;

export interface TransactionFilter {
  accountId: string;
  search: string;
}

const PAGE = 50;

/** A filtered, paged list of transactions. `version` changes whenever new data may have arrived. */
export function useTransactions(filter: TransactionFilter, version: string, instanceId: string | null) {
  const [page, setPage] = useState<{ key: string; items: TransactionView[]; total: number } | null>(null);
  const key = `${filter.accountId}|${filter.search}|${version}`;

  const load = useCallback(
    async (offset: number, previous: TransactionView[]) => {
      const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (filter.accountId) query.set("accountId", filter.accountId);
      if (filter.search) query.set("search", filter.search);
      try {
        const response = await fetch(withInstance(`/api/v1/finance/transactions?${query}`, instanceId), { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { items: TransactionView[]; total: number };
        setPage({ key: `${filter.accountId}|${filter.search}|${version}`, items: [...previous, ...body.items], total: body.total });
      } catch {
        // keep the current list
      }
    },
    [filter.accountId, filter.search, version, instanceId],
  );

  useEffect(() => {
    // A short delay so typing in the search box does not fire a request per keystroke.
    const timer = setTimeout(() => void load(0, []), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const current = page?.key === key ? page : null;
  return {
    items: current?.items ?? null,
    total: current?.total ?? 0,
    loadMore: () => (current ? load(current.items.length, current.items) : undefined),
  };
}

/**
 * The net-worth history. Not part of the polled state: it changes only when a
 * sync lands, so it is fetched once and again whenever `version` changes.
 */
export function useNetWorth(version: string, instanceId: string | null) {
  const [points, setPoints] = useState<NetWorthPoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(withInstance("/api/v1/finance/net-worth", instanceId), { cache: "no-store" });
        if (cancelled) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as { points: NetWorthPoint[] };
        if (cancelled) return;
        setPoints(body.points);
        setFailed(false);
      } catch {
        // Keep showing what was there; with nothing to show, say so.
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [version, attempt, instanceId]);

  return { points, failed, retry: () => setAttempt((n) => n + 1) };
}
