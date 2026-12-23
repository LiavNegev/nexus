import { NexusMarkParts } from "./nexus-mark";

/*
 * The look of the full-screen loading cover, shared by the splash itself (splash.tsx) and by the
 * root layout's stand-in while the session lookup is slow (app/layout.tsx). No hooks, so the
 * server can render it on its own. Styles are inline so the very first paint has them even if
 * the stylesheet is slow; colours come from the theme variables, with fallbacks for the moment
 * before the theme is known.
 *
 * Two faces, picked by CSS before any script of the page runs:
 *   - launch (the first page of a visit): the nodes appear, the lines draw the N, then NEXUS
 *     enters (about 2 s), then the orange nodes breathe while data is still loading;
 *   - reload (a refresh later in the same visit, marked by the `nx-relaunch` class the head script
 *     in app/layout.tsx puts on <html>): the page loader, the N drawing and erasing in a loop.
 * After 10 s both give way to "taking longer than usual" and a reload link (pure CSS, so it also
 * works when no script ever ran). Reduced motion shows the finished mark, still.
 */
const CSS = `
.nx-splash{--nx-ink:#0D0D0D;position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;
  background:var(--bg,#F4F4F5);color:var(--text,#1A1A1A);transition:opacity 260ms ease-out,visibility 0s linear 260ms}
:root[data-theme=dark] .nx-splash{--nx-ink:#D4D4D8}
@media (prefers-color-scheme:dark){:root:not([data-theme]) .nx-splash{--nx-ink:#D4D4D8;background:#0D0D0D;color:#D4D4D8}}
.nx-splash[data-state=leaving]{opacity:0;visibility:hidden;pointer-events:none}
.nx-splash>*{grid-area:1/1}
.nx-splash .nx-m-ink{stroke:var(--nx-ink)}
.nx-splash .nx-m-line{stroke-dasharray:1 1;stroke-dashoffset:0}
.nx-splash .nx-m-node{transform-box:fill-box;transform-origin:center}
.nx-splash .nx-s-launch{display:flex;flex-direction:column;align-items:center;gap:22px}
.nx-splash .nx-s-word{font:700 28px/1 var(--font-space-grotesk),system-ui,sans-serif;letter-spacing:.2em;margin-inline-start:.2em;color:var(--nx-ink)}
.nx-splash .nx-s-reload{display:none}
:root.nx-relaunch .nx-splash .nx-s-launch{display:none}
:root.nx-relaunch .nx-splash .nx-s-reload{display:block}
.nx-splash .nx-s-fail{display:flex;visibility:hidden;max-width:22rem;padding:0 1.5rem;text-align:center;flex-direction:column;align-items:center;gap:12px}
.nx-splash .nx-s-fail p{margin:0;color:var(--muted,#5D5D63);font-size:.875rem;line-height:1.4}
.nx-splash .nx-s-fail strong{font-size:1rem;color:var(--text,#1A1A1A)}
.nx-splash .nx-s-retry{display:inline-flex;align-items:center;height:2.5rem;padding:0 1rem;border-radius:var(--token-radius-md,10px);
  background:var(--accent,#FF6B1A);color:var(--accent-fg,#0D0D0D);font-weight:600;text-decoration:none}
@media (prefers-reduced-motion:no-preference){
  .nx-s-launch .nx-m-node{opacity:0;animation:nx-s-pop .42s cubic-bezier(.34,1.56,.64,1) forwards}
  .nx-s-launch .nx-m-n1{animation-delay:.05s}
  .nx-s-launch .nx-m-n2{animation-delay:.17s}
  .nx-s-launch .nx-m-n3{animation-delay:.29s}
  .nx-s-launch .nx-m-n4{animation-delay:.41s}
  .nx-s-launch .nx-m-line{stroke-dashoffset:1;animation:nx-s-draw .34s cubic-bezier(.65,0,.35,1) forwards}
  .nx-s-launch .nx-m-l1{animation-delay:.62s}
  .nx-s-launch .nx-m-l2{animation-delay:.94s;animation-duration:.42s}
  .nx-s-launch .nx-m-l3{animation-delay:1.34s}
  .nx-s-launch .nx-s-word{opacity:0;animation:nx-s-enter .55s cubic-bezier(.22,1,.36,1) 1.62s forwards}
  .nx-s-launch .nx-m-n2,.nx-s-launch .nx-m-n3{animation:nx-s-pop .42s cubic-bezier(.34,1.56,.64,1) forwards,nx-s-breathe 1.6s ease-in-out 2.3s infinite}
  .nx-s-launch .nx-m-n2{animation-delay:.17s,2.3s}
  .nx-s-launch .nx-m-n3{animation-delay:.29s,3.1s}
  .nx-s-reload .nx-m-l1{animation:nx-s-loop1 1.8s ease-in-out infinite}
  .nx-s-reload .nx-m-l2{animation:nx-s-loop2 1.8s ease-in-out infinite}
  .nx-s-reload .nx-m-l3{animation:nx-s-loop3 1.8s ease-in-out infinite}
}
.nx-splash .nx-s-launch,.nx-splash .nx-s-reload{animation:nx-s-hide 0s linear 10s forwards}
.nx-splash .nx-s-fail{animation:nx-s-show 0s linear 10s forwards}
@keyframes nx-s-pop{0%{opacity:0;transform:scale(.2)}100%{opacity:1;transform:scale(1)}}
@keyframes nx-s-draw{to{stroke-dashoffset:0}}
@keyframes nx-s-enter{0%{opacity:0;transform:translateY(10px);letter-spacing:.55em}100%{opacity:1;transform:none;letter-spacing:.2em}}
@keyframes nx-s-breathe{0%,100%{opacity:1}50%{opacity:.5}}
@keyframes nx-s-loop1{0%{stroke-dashoffset:1}15%,52%{stroke-dashoffset:0}67%,100%{stroke-dashoffset:-1}}
@keyframes nx-s-loop2{0%,15%{stroke-dashoffset:1}32%,67%{stroke-dashoffset:0}84%,100%{stroke-dashoffset:-1}}
@keyframes nx-s-loop3{0%,32%{stroke-dashoffset:1}47%,82%{stroke-dashoffset:0}97%,100%{stroke-dashoffset:-1}}
@keyframes nx-s-hide{to{visibility:hidden}}
@keyframes nx-s-show{to{visibility:visible}}
`;

export interface SplashText {
  wordmark: string;
  label: string;
  slowTitle: string;
  slowBody: string;
  retry: string;
}

export function SplashView({ text, state = "shown", standIn = false }: { text: SplashText; state?: "shown" | "leaving"; standIn?: boolean }) {
  return (
    <>
      <style>{CSS}</style>
      <div className="nx-splash" data-state={state} data-nx-standin={standIn ? "" : undefined} role="status" aria-live="polite" aria-busy={state !== "leaving"}>
        <div className="nx-s-launch" dir="ltr">
          <NexusMarkParts size={112} />
          <span className="nx-s-word" aria-hidden>
            {text.wordmark}
          </span>
        </div>
        <div className="nx-s-reload" dir="ltr">
          <NexusMarkParts size={64} />
        </div>
        <span className="sr-only">{text.label}</span>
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
