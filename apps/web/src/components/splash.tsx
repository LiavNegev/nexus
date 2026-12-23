"use client";

import { useEffect, useState } from "react";
import { LAUNCHED_KEY } from "@/lib/launch";
import { SplashView, type SplashText } from "./splash-view";

/*
 * The full-screen cover shown on a full page load. It is in the server HTML, so it is on screen
 * from the very first paint, before any JavaScript has loaded.
 *
 * The first page of a visit shows the launch animation (splash-view.tsx); a refresh later in the
 * same visit shows the page loader instead (the head script in app/layout.tsx decides, from
 * sessionStorage, before the first paint). The cover leaves when all of these are true:
 *   - the animation had its time: LAUNCH_MS for the launch (it always plays to the end),
 *     RELOAD_MS for a refresh (one smooth beat, no flicker);
 *   - this component has hydrated (the page answers clicks) and the web fonts are in;
 *   - the page has its data: no page loader and no slow-session stand-in is on screen;
 *   - on launch, the other screens are preloaded (live-data.tsx publishes that as
 *     window.__nxPreload), or PRELOAD_CAP_MS has passed, so one slow screen cannot hold the app
 *     back. A refresh does not wait for this.
 * After 10 seconds the CSS alone swaps the animation for "taking longer than usual" and a reload
 * link, which works without JavaScript. It lives in the root layout, which stays mounted across
 * in-app navigation, so it only ever shows on a full page load.
 */

/** No JavaScript at all: the page itself is server-rendered and readable, so hide the cover. */
const NOSCRIPT_CSS = ".nx-splash{display:none!important}";

const LAUNCH_MS = 2300;
const RELOAD_MS = 600;
const PRELOAD_CAP_MS = 8000;

declare global {
  interface Window {
    /** Resolves when the other screens and their data are preloaded (components/live-data.tsx). */
    __nxPreload?: Promise<unknown>;
  }
}

export type { SplashText };

function pageHasData(): boolean {
  // data-nx-reopening: the last screen is about to replace Home (components/last-screen.tsx).
  return !document.querySelector("[data-nx-page-loader], [data-nx-standin], html[data-nx-reopening]");
}

export function Splash({ text }: { text: SplashText }) {
  const [state, setState] = useState<"shown" | "leaving" | "gone">("shown");

  useEffect(() => {
    const started = performance.now();
    const relaunch = document.documentElement.classList.contains("nx-relaunch");
    const minMs = relaunch ? RELOAD_MS : LAUNCH_MS;
    let fontsReady = false;
    let preloaded = false;
    let watching = false;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => (fontsReady = true));
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - started;
      const inShell = !!document.querySelector("[data-nx-shell]");
      if (window.__nxPreload && !watching) {
        watching = true;
        void window.__nxPreload.finally(() => (preloaded = true));
      }
      // Signed-out pages have no app shell and nothing to preload; a refresh waits only for the
      // page itself (the other screens keep preloading behind it).
      const preloadDone = relaunch || !inShell || preloaded || elapsed > PRELOAD_CAP_MS;
      if (elapsed >= minMs && fontsReady && pageHasData() && preloadDone) {
        window.clearInterval(timer);
        try {
          sessionStorage.setItem(LAUNCHED_KEY, "1");
        } catch {
          // Private mode without storage: every load shows the launch animation, which is fine.
        }
        setState("leaving");
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (state !== "leaving") return;
    // Matches the 260 ms fade in CSS (0 under reduced motion, then this only removes the node).
    const id = window.setTimeout(() => setState("gone"), 280);
    return () => window.clearTimeout(id);
  }, [state]);

  if (state === "gone") return null;
  return (
    <>
      <noscript>
        <style>{NOSCRIPT_CSS}</style>
      </noscript>
      <SplashView text={text} state={state} />
    </>
  );
}
