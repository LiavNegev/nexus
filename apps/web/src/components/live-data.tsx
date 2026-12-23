"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { SAVED_DATA_CACHE } from "@/lib/saved-data";
import { clearViewState } from "@/lib/view-state";

/*
 * Keeps the signed-in app's data fresh without ever showing an empty page.
 *
 *   - Preload: on start, every screen in the navigation is prefetched in full (page and data), so
 *     moving between screens is instant: the client router keeps those answers for 5 minutes
 *     (staleTimes in next.config.ts). The startup splash waits for this (window.__nxPreload).
 *   - Silent refresh: every 5 minutes while the page is visible, and when the user comes back
 *     after AWAY_MS away, the current page is refreshed in a transition (old data stays on screen
 *     until the new data is in), then the other screens are prefetched again.
 *   - Manual refresh: the header's refresh button; the page loader covers the page until done.
 *   - Offline: when the browser is offline or the server does not answer its health check, the
 *     app keeps showing the last saved data (the service worker serves saved pages after a full
 *     reload), says so with the time it was saved, blocks actions that need the server, and
 *     refreshes by itself when the server answers again.
 */

const REFRESH_EVERY_MS = 5 * 60_000;
const AWAY_MS = 3 * 60_000;
const OFFLINE_PROBE_MS = 20_000;
const PRELOAD_CAP_MS = 7_000;
const MANUAL_MIN_MS = 700;
const HEALTH_TIMEOUT_MS = 5_000;

interface LiveDataValue {
  offline: boolean;
  /** True while a manual refresh runs: the page loader covers the page. */
  refreshing: boolean;
  /** When the data on screen was read on the server (ms), from the page's data-nx-at stamp. */
  savedAt: number | null;
  refresh: () => void;
}

const LiveDataContext = createContext<LiveDataValue>({ offline: false, refreshing: false, savedAt: null, refresh: () => {} });

export const useLiveData = () => useContext(LiveDataContext);

type Router = ReturnType<typeof useRouter>;

/** Prefetches every screen in full and resolves when their answers are in (or after a cap). */
function prefetchAll(router: Router, hrefs: readonly string[]): Promise<void> {
  const targets = [...new Set(hrefs)].filter((h) => h !== window.location.pathname);
  const full = { kind: "full" } as unknown as Parameters<Router["prefetch"]>[1];
  if (targets.length === 0) return Promise.resolve();
  if (typeof PerformanceObserver === "undefined") {
    targets.forEach((h) => router.prefetch(h, full));
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const left = new Set(targets);
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(cap);
      resolve();
    };
    // A prefetch is an RSC request (?_rsc=...) for the screen's path; it shows up here once answered.
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const url = new URL(entry.name, window.location.href);
        if (url.searchParams.has("_rsc")) left.delete(url.pathname);
      }
      if (left.size === 0) finish();
    });
    observer.observe({ type: "resource", buffered: false });
    const cap = window.setTimeout(finish, PRELOAD_CAP_MS);
    targets.forEach((h) => router.prefetch(h, full));
  });
}

/** True when the server answers its health check (it is not in the service worker's saved pages). */
async function serverAnswers(): Promise<boolean> {
  if (!navigator.onLine) return false;
  try {
    const response = await fetch("/api/v1/health", { cache: "no-store", signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return response.ok;
  } catch {
    return false;
  }
}

function readSavedAt(): number | null {
  const value = Number(document.querySelector("main [data-nx-at]")?.getAttribute("data-nx-at"));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Elements whose click needs the server; tabs, menus, links and marked controls stay usable offline. */
const ACTION = "button, input, select, textarea, [role=switch], [role=checkbox], [data-needs-server]";
function needsServer(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target.closest(ACTION) : null;
  if (!el || el.closest("[data-offline-ok]") || el.matches("[role=tab], [aria-expanded]")) return false;
  return !!el.closest("main") || el.matches("[data-needs-server]");
}

export function LiveData({ hrefs, children }: { hrefs: readonly string[]; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const lastRefresh = useRef(0);
  const run = useRef<{ manual: boolean; startedAt: number } | null>(null);
  const hrefsKey = hrefs.join("|");
  const hrefsRef = useRef(hrefs);
  useEffect(() => {
    hrefsRef.current = hrefs;
  });
  // The stamp is read from the page once it is on screen (next frame), not during render.
  const syncSavedAt = useCallback(() => {
    const id = window.requestAnimationFrame(() => setSavedAt(readSavedAt()));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const refresh = useCallback(
    async (manual: boolean) => {
      if (run.current) return;
      run.current = { manual, startedAt: Date.now() };
      if (manual) setRefreshing(true);
      const reachable = await serverAnswers();
      setOffline(!reachable);
      if (!reachable) {
        run.current = null;
        setRefreshing(false);
        return;
      }
      lastRefresh.current = Date.now();
      startTransition(() => router.refresh());
    },
    [router],
  );

  // A refresh has finished once its transition is no longer pending: prefetch the other screens
  // again (a refresh empties the router's cache) and lift the loader after a short minimum.
  useEffect(() => {
    if (pending || !run.current) return;
    const { manual, startedAt } = run.current;
    run.current = null;
    const stopSync = syncSavedAt();
    void prefetchAll(router, hrefsRef.current);
    if (!manual) return stopSync;
    const id = window.setTimeout(() => setRefreshing(false), Math.max(0, MANUAL_MIN_MS - (Date.now() - startedAt)));
    return () => {
      stopSync();
      window.clearTimeout(id);
    };
  }, [pending, router, syncSavedAt]);

  // Start: preload every screen (the splash waits for it) and check the server once.
  useEffect(() => {
    lastRefresh.current = Date.now();
    window.__nxPreload = prefetchAll(router, hrefsRef.current);
    void serverAnswers().then((ok) => setOffline(!ok));
    return syncSavedAt();
  }, [router, hrefsKey, syncSavedAt]);

  // The stamp of the screen now on show (moving between screens changes it).
  useEffect(() => syncSavedAt(), [pathname, syncSavedAt]);

  // Every 5 minutes while visible, and on coming back after a few minutes away.
  useEffect(() => {
    let hiddenAt = 0;
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastRefresh.current >= REFRESH_EVERY_MS) void refresh(false);
    }, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) void refresh(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  // Connection lost and found: the browser's events, plus a health check every 20 s while offline.
  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => void refresh(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    const probe = offline ? window.setInterval(() => void refresh(false), OFFLINE_PROBE_MS) : undefined;
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (probe) window.clearInterval(probe);
    };
  }, [offline, refresh]);

  // Offline: mark <html> (styles in globals.css) and stop clicks and form posts that need the server.
  useEffect(() => {
    if (!offline) return;
    document.documentElement.dataset.nxOffline = "";
    const stopSync = syncSavedAt();
    const block = (event: Event) => {
      if (event.type === "submit" ? !!(event.target as Element).closest?.("main") : needsServer(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", block, true);
    document.addEventListener("submit", block, true);
    return () => {
      stopSync();
      delete document.documentElement.dataset.nxOffline;
      document.removeEventListener("click", block, true);
      document.removeEventListener("submit", block, true);
    };
  }, [offline, syncSavedAt]);

  return (
    <LiveDataContext.Provider value={{ offline, refreshing, savedAt, refresh: () => void refresh(true) }}>{children}</LiveDataContext.Provider>
  );
}

/** Forgets every saved page and where the user was (sign-out, and any signed-out page as a safety net). */
export async function clearSavedData(): Promise<void> {
  clearViewState();
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "clear-saved-data" });
    if ("caches" in window) await caches.delete(SAVED_DATA_CACHE);
  } catch {
    // Storage unavailable (private mode): there is nothing saved either.
  }
}
