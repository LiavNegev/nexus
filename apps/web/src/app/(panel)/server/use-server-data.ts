"use client";

import { useCallback, useEffect, useState } from "react";
import type { HistoryPoint, HistoryRange, ServerOverview } from "@/lib/server-data";

const OVERVIEW_REFRESH_MS = 10_000;
const HISTORY_REFRESH_MS = 60_000;

/** Runs `callback` on an interval, skipping ticks while the tab is hidden. */
export function useInterval(callback: () => void, ms: number, immediate = false) {
  useEffect(() => {
    const first = immediate ? setTimeout(callback, 0) : undefined;
    const timer = setInterval(() => {
      if (!document.hidden) callback();
    }, ms);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [callback, ms, immediate]);
}

/** Server overview that keeps itself fresh. `refresh` forces an immediate reload. */
export function useServerOverview(initial: ServerOverview) {
  const [overview, setOverview] = useState(initial);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/server", { cache: "no-store" });
      if (response.ok) setOverview((await response.json()) as ServerOverview);
    } catch {
      // Keep showing the last data; the "updated" time makes staleness visible.
    }
  }, []);
  useInterval(refresh, OVERVIEW_REFRESH_MS);
  return { overview, refresh };
}

/** History for the host, or for one container. Null while the first load is running. */
export function useHistory(range: HistoryRange, container?: string) {
  const [state, setState] = useState<{ key: string; points: HistoryPoint[] } | null>(null);
  const key = `${range}:${container ?? ""}`;

  const load = useCallback(async () => {
    const query = new URLSearchParams({ range });
    if (container) query.set("container", container);
    try {
      const response = await fetch(`/api/v1/server/history?${query}`, { cache: "no-store" });
      if (!response.ok) return;
      const body = (await response.json()) as { points: HistoryPoint[] };
      setState({ key: `${range}:${container ?? ""}`, points: body.points });
    } catch {
      // Leave the previous chart in place.
    }
  }, [range, container]);

  // Loads right away, again whenever the range changes, and then once a minute.
  useInterval(load, HISTORY_REFRESH_MS, true);

  // Points from a previous range are not shown under the new range's label.
  return state?.key === key ? state.points : null;
}
