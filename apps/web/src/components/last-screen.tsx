"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { LAUNCHED_KEY } from "@/lib/launch";
import { SAVED_DATA_CACHE } from "@/lib/saved-data";
import { isRecent, readLastScreen, reopenTargets, saveLastScreen } from "@/lib/view-state";

/*
 * Reopening the panel returns to the last screen if it was in use less than 3 hours ago, else Home.
 *
 *   - "Reopening" is a new tab or a new launch of the installed app at "/" (its start page). A
 *     refresh stays where it is, and a link or bookmark to another page opens that page.
 *   - It happens under the launch splash, which waits for it (data-nx-reopening on <html>).
 *   - The installed app can also be resumed, or reloaded by the phone, on an old page: after 3
 *     hours that goes Home too. A browser tab that was simply left open is never moved.
 */

const TOUCH_EVERY_MS = 60_000;
const REOPEN_CAP_MS = 5_000;
const CHECK_TIMEOUT_MS = 3_000;

const here = () => window.location.pathname + window.location.search;
const installed = () => window.matchMedia("(display-mode: standalone)").matches;

function firstPageOfVisit(): boolean {
  try {
    return !sessionStorage.getItem(LAUNCHED_KEY);
  } catch {
    return false;
  }
}

/**
 * True when the page opens for this user (not a 404, a redirect or an error); null when the server
 * cannot be reached. A slow page is sent with status 200 before it is known to exist, so the time
 * stamp that only a finished page carries (lib/defer-page.tsx) is what counts.
 */
async function opens(path: string): Promise<boolean | null> {
  try {
    const response = await fetch(path, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (response.status >= 500) return null;
    return response.ok && (await response.text()).includes("data-nx-at");
  } catch {
    return null;
  }
}

async function savedOffline(path: string): Promise<boolean> {
  try {
    return !!(await caches.match(window.location.origin + path, { cacheName: SAVED_DATA_CACHE, ignoreVary: true }));
  } catch {
    return false;
  }
}

export function LastScreen({ screens }: { screens: readonly string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const screensRef = useRef(screens);
  // While a screen is being reopened, Home must not be saved over it.
  const reopening = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    const last = readLastScreen();
    if (!last) return;
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (!isRecent(last)) {
      if (window.location.pathname !== "/" && installed() && navigation?.type !== "navigate") router.replace("/");
      return;
    }
    if (here() !== "/" || !firstPageOfVisit()) return;
    const targets = reopenTargets(last.path, screensRef.current);
    if (targets.length === 0) return;

    let left = false;
    const done = () => {
      left = true;
      reopening.current = false;
      delete root.dataset.nxReopening;
    };
    reopening.current = true;
    root.dataset.nxReopening = "";
    const cap = window.setTimeout(done, REOPEN_CAP_MS);
    void (async () => {
      for (const target of targets) {
        const ok = await opens(target);
        if (left) return;
        if (ok) return router.replace(target);
        // No server: a full load shows the copy the service worker saved, when there is one.
        if (ok === null && (await savedOffline(target)) && !left) return window.location.replace(target);
      }
      done();
      saveLastScreen(here());
    })();
    return () => {
      window.clearTimeout(cap);
      done();
    };
  }, [router]);

  // Save the screen on every move, and keep its time fresh while it is in use.
  useEffect(() => {
    if (reopening.current) {
      if (pathname === "/") return;
      reopening.current = false;
      delete document.documentElement.dataset.nxReopening;
    }
    saveLastScreen(here());
  }, [pathname]);

  useEffect(() => {
    const save = () => {
      if (!reopening.current) saveLastScreen(here());
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return save();
      const last = readLastScreen();
      if (last && !isRecent(last) && installed() && window.location.pathname !== "/") router.replace("/");
      else save();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") save();
    }, TOUCH_EVERY_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router]);

  return null;
}
