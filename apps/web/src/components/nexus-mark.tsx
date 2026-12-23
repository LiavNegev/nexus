/*
 * The Nexus mark (brand/svg/nexus-mark.svg: the N made of connected nodes) split into its parts,
 * so the splash and the page loader can animate them. Same geometry and colours as the brand file;
 * the silver parts take the "ink" colour (lab-black on light, silver on dark, as
 * nexus-mark-on-light.svg does). Each line is drawn in the order a pen would write the N: up the
 * left side, down the diagonal, up the right side. The mark never mirrors in RTL (SVG drawings do not flip, and its containers are dir="ltr").
 * No hooks, so the server renders it into the first HTML.
 */
export function NexusMarkParts({ size, className }: { size: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 100 100" className={className} overflow="visible">
      <g fill="none" strokeWidth="7">
        <line className="nx-m-line nx-m-l1 nx-m-ink" pathLength={1} x1="26" y1="70" x2="26" y2="24" />
        <line className="nx-m-line nx-m-l2" pathLength={1} x1="26" y1="24" x2="74" y2="76" stroke="#FF6B1A" strokeLinecap="round" />
        <line className="nx-m-line nx-m-l3 nx-m-ink" pathLength={1} x1="74" y1="76" x2="74" y2="30" />
      </g>
      <circle className="nx-m-node nx-m-n1 nx-m-ink" cx="26" cy="76" r="7.5" fill="none" strokeWidth="5" />
      <circle className="nx-m-node nx-m-n2" cx="26" cy="24" r="9" fill="#FF6B1A" />
      <circle className="nx-m-node nx-m-n3" cx="74" cy="76" r="9" fill="#FF6B1A" />
      <circle className="nx-m-node nx-m-n4 nx-m-ink" cx="74" cy="24" r="7.5" fill="none" strokeWidth="5" />
    </svg>
  );
}

/**
 * The page loader: the N draws itself and erases again in a loop (styles in globals.css,
 * `.nx-loader`). Used while a page has no data yet and while the current page refreshes; the
 * startup splash is a different, one-time animation (splash-view.tsx).
 */
export function PageLoaderMark({ size = 56 }: { size?: number }) {
  return <NexusMarkParts size={size} className="nx-loader" />;
}
