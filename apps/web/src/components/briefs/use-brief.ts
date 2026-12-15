"use client";

import type { Brief } from "@panel/core/briefs/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { withInstance } from "@/lib/instance";

// Until the first answer says how often to ask again.
const FIRST_REFRESH_SECONDS = 60;
// A request that never answers must end as `failed`, not as a skeleton forever.
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Loads one module's brief by itself (so one slow integration never holds up the page) and asks
 * again every `refreshSeconds` the brief itself asked for, while the tab is visible. A failed
 * refresh keeps the last good data and only raises `failed`.
 */
export function useBrief(module: string, instanceId: string | null) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useRef(FIRST_REFRESH_SECONDS);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await fetch(withInstance(`/api/v1/briefs/${module}`, instanceId), { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as Brief;
        refresh.current = next.refreshSeconds;
        setBrief(next);
        setFailed(false);
      } catch (error) {
        if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setFailed(true);
      }
    },
    [module, instanceId],
  );

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => {
        // A hidden tab does not poll; it catches up when it becomes visible again.
        if (document.visibilityState === "visible") void load(controller.signal);
        schedule();
      }, refresh.current * 1000);
    };
    // Started from a timer, not the effect body (the answer sets state); the schedule starts once
    // the first answer has said how often to ask.
    const first = setTimeout(() => void load(controller.signal).then(schedule), 0);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(controller.signal);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearTimeout(first);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const retry = useCallback(() => {
    setFailed(false);
    void load();
  }, [load]);

  return { brief, failed, retry };
}
