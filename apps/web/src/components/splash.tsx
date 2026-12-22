"use client";

import { useEffect, useState } from "react";

/*
 * Startup splash. It is in the server HTML, so it is on screen from the very first paint, before
 * any JavaScript has loaded. It leaves once this component has hydrated (the page answers clicks)
 * and the web fonts are in, so nobody sees a page that looks ready but does not react yet, or text
 * jumping when the fonts swap. If that has not happened after 10 seconds (the script failed or the
 * network is stuck), the CSS alone swaps the animation for a message and a reload link, which works
 * without JavaScript.
 *
 * It lives in the root layout, which stays mounted across in-app navigation, so it only ever shows
 * on a full page load. Its styles are inline here (not in globals.css) so the very first paint has
 * them even if the stylesheet is slow; colours come from the theme variables with fallbacks.
 */
const CSS = `
#nx-splash{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;
  background:var(--bg,#F4F4F5);color:var(--text,#1A1A1A);transition:opacity 220ms ease-out,visibility 0s linear 220ms}
@media (prefers-color-scheme:dark){html:not([data-theme]) #nx-splash{background:#0D0D0D;color:#D4D4D8}}
#nx-splash[data-state=leaving]{opacity:0;visibility:hidden;pointer-events:none}
#nx-splash>*{grid-area:1/1}
#nx-splash .nx-s-mark{display:flex;flex-direction:column;align-items:center;gap:14px}
#nx-splash .nx-s-word{font:700 15px/1 var(--font-space-grotesk),system-ui,sans-serif;letter-spacing:.3em;color:var(--muted,#5D5D63)}
#nx-splash .nx-s-fail{display:flex;visibility:hidden;max-width:22rem;padding:0 1.5rem;text-align:center;flex-direction:column;align-items:center;gap:12px}
#nx-splash .nx-s-fail p{margin:0;color:var(--muted,#5D5D63);font-size:.875rem;line-height:1.4}
#nx-splash .nx-s-fail strong{font-size:1rem;color:var(--text,#1A1A1A)}
#nx-splash .nx-s-retry{display:inline-flex;align-items:center;height:2.5rem;padding:0 1rem;border-radius:var(--token-radius-md,10px);
  background:var(--accent,#FF6B1A);color:var(--accent-fg,#0D0D0D);font-weight:600;text-decoration:none}
#nx-splash .nx-s-line{stroke-dasharray:1;stroke-dashoffset:0}
@media (prefers-reduced-motion:no-preference){
  #nx-splash .nx-s-line{animation:nx-s-draw 1.6s ease-in-out infinite}
  #nx-splash .nx-s-node{animation:nx-s-breathe 1.6s ease-in-out infinite}
  #nx-splash .nx-s-node.nx-s-b{animation-delay:.8s}
}
#nx-splash .nx-s-mark{animation:nx-s-hide 0s linear 10s forwards}
#nx-splash .nx-s-fail{animation:nx-s-show 0s linear 10s forwards}
@keyframes nx-s-draw{0%{stroke-dashoffset:1}45%,70%{stroke-dashoffset:0}100%{stroke-dashoffset:-1}}
@keyframes nx-s-breathe{50%{opacity:.45}}
@keyframes nx-s-hide{to{visibility:hidden}}
@keyframes nx-s-show{to{visibility:visible}}
`;

/** No JavaScript at all: the page itself is server-rendered and readable, so hide the splash. */
const NOSCRIPT_CSS = "#nx-splash{display:none!important}";

export interface SplashText {
  wordmark: string;
  label: string;
  slowTitle: string;
  slowBody: string;
  retry: string;
}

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
      <style>{CSS}</style>
      <noscript>
        <style>{NOSCRIPT_CSS}</style>
      </noscript>
      <div id="nx-splash" data-state={state} role="status" aria-live="polite" aria-busy={state === "shown"}>
        <div className="nx-s-mark" dir="ltr">
          <svg aria-hidden width="72" height="72" viewBox="0 0 100 100">
            <rect width="100" height="100" rx="22" fill="#0D0D0D" />
            <g transform="translate(17 17) scale(0.66)">
              <g fill="none" strokeWidth="7">
                <line x1="26" y1="70" x2="26" y2="24" stroke="#D4D4D8" />
                <line x1="74" y1="76" x2="74" y2="30" stroke="#D4D4D8" />
                <line className="nx-s-line" pathLength={1} x1="26" y1="24" x2="74" y2="76" stroke="#FF6B1A" strokeLinecap="round" />
              </g>
              <circle className="nx-s-node" cx="26" cy="24" r="9" fill="#FF6B1A" />
              <circle className="nx-s-node nx-s-b" cx="74" cy="76" r="9" fill="#FF6B1A" />
              <circle cx="26" cy="76" r="7.5" fill="none" stroke="#D4D4D8" strokeWidth="5" />
              <circle cx="74" cy="24" r="7.5" fill="none" stroke="#D4D4D8" strokeWidth="5" />
            </g>
          </svg>
          <span className="nx-s-word" aria-hidden>
            {text.wordmark}
          </span>
          <span className="sr-only">{text.label}</span>
        </div>
        <div className="nx-s-fail" role="alert">
          <strong>{text.slowTitle}</strong>
          <p>{text.slowBody}</p>
          {/* A plain link to this same address: a full reload that works even if no script ever ran. */}
          <a className="nx-s-retry" href="">
            {text.retry}
          </a>
        </div>
      </div>
    </>
  );
}
