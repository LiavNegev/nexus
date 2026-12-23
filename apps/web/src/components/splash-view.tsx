/*
 * The look of the startup splash (the animated Nexus tile, then after 10 s a message and a reload
 * link), shared by the splash itself (splash.tsx) and by the root layout's stand-in while the
 * session lookup is slow (app/layout.tsx). No hooks, so the server can render it on its own.
 * Styles are inline so the very first paint has them even if the stylesheet is slow; colours
 * come from the theme variables, with fallbacks for the moment before the theme is known.
 */
const CSS = `
.nx-splash{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;
  background:var(--bg,#F4F4F5);color:var(--text,#1A1A1A);transition:opacity 220ms ease-out,visibility 0s linear 220ms}
@media (prefers-color-scheme:dark){html:not([data-theme]) .nx-splash{background:#0D0D0D;color:#D4D4D8}}
.nx-splash[data-state=leaving]{opacity:0;visibility:hidden;pointer-events:none}
.nx-splash>*{grid-area:1/1}
.nx-splash .nx-s-mark{display:flex;flex-direction:column;align-items:center;gap:14px}
.nx-splash .nx-s-word{font:700 15px/1 var(--font-space-grotesk),system-ui,sans-serif;letter-spacing:.3em;color:var(--muted,#5D5D63)}
.nx-splash .nx-s-fail{display:flex;visibility:hidden;max-width:22rem;padding:0 1.5rem;text-align:center;flex-direction:column;align-items:center;gap:12px}
.nx-splash .nx-s-fail p{margin:0;color:var(--muted,#5D5D63);font-size:.875rem;line-height:1.4}
.nx-splash .nx-s-fail strong{font-size:1rem;color:var(--text,#1A1A1A)}
.nx-splash .nx-s-retry{display:inline-flex;align-items:center;height:2.5rem;padding:0 1rem;border-radius:var(--token-radius-md,10px);
  background:var(--accent,#FF6B1A);color:var(--accent-fg,#0D0D0D);font-weight:600;text-decoration:none}
.nx-splash .nx-s-line{stroke-dasharray:1;stroke-dashoffset:0}
@media (prefers-reduced-motion:no-preference){
  .nx-splash .nx-s-line{animation:nx-s-draw 1.6s ease-in-out infinite}
  .nx-splash .nx-s-node{animation:nx-s-breathe 1.6s ease-in-out infinite}
  .nx-splash .nx-s-node.nx-s-b{animation-delay:.8s}
}
.nx-splash .nx-s-mark{animation:nx-s-hide 0s linear 10s forwards}
.nx-splash .nx-s-fail{animation:nx-s-show 0s linear 10s forwards}
@keyframes nx-s-draw{0%{stroke-dashoffset:1}45%,70%{stroke-dashoffset:0}100%{stroke-dashoffset:-1}}
@keyframes nx-s-breathe{50%{opacity:.45}}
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

export function SplashView({ text, state = "shown" }: { text: SplashText; state?: "shown" | "leaving" }) {
  return (
    <>
      <style>{CSS}</style>
    <div className="nx-splash" data-state={state} role="status" aria-live="polite" aria-busy={state !== "leaving"}>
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
