"use client";

import { useEffect, useState } from "react";
import { SplashView, type SplashText } from "./splash-view";

/*
 * Startup splash. It is in the server HTML, so it is on screen from the very first paint, before
 * any JavaScript has loaded. It leaves once this component has hydrated (the page answers clicks)
 * and the web fonts are in, so nobody sees a page that looks ready but does not react yet, or text
 * jumping when the fonts swap. If that has not happened after 10 seconds (the script failed or the
 * network is stuck), the CSS alone swaps the animation for a message and a reload link, which works
 * without JavaScript. It lives in the root layout, which stays mounted across in-app navigation,
 * so it only ever shows on a full page load.
 */

/** No JavaScript at all: the page itself is server-rendered and readable, so hide the splash. */
const NOSCRIPT_CSS = ".nx-splash{display:none!important}";

export type { SplashText };

export function Splash({ text }: { text: SplashText }) {
  const [state, setState] = useState<"shown" | "leaving" | "gone">("shown");

  useEffect(() => {
    let cancelled = false;
    // Hydrated (this effect runs) + fonts loaded = ready. fonts.ready resolves on failure too.
    const fonts = document.fonts?.ready ?? Promise.resolve();
    fonts.then(() => {
      if (!cancelled) setState("leaving");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state !== "leaving") return;
    // Matches the 220 ms fade in CSS (0 under reduced motion, then this only removes the node).
    const id = window.setTimeout(() => setState("gone"), 240);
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
