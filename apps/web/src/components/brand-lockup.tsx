import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

type LockupSize = "sidebar" | "bar" | "hero";

// Tile and text sizes per placement. Text sizes are in px so the lockup is the same in every locale.
const SIZES: Record<LockupSize, { tile: number; text: number; tracking: string; tagline: boolean }> = {
  sidebar: { tile: 32, text: 18, tracking: "0.18em", tagline: false },
  bar: { tile: 28, text: 16, tracking: "0.18em", tagline: false },
  hero: { tile: 60, text: 28, tracking: "0.2em", tagline: true },
};

/** The Nexus app tile. Fixed brand art, so its colours are the one place hex values are allowed. */
export function BrandTile({ size, className }: { size: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 100 100" className={cn("shrink-0", className)}>
      <rect width="100" height="100" rx="22" fill="#0D0D0D" />
      <g transform="translate(17 17) scale(0.66)">
        <g fill="none" strokeWidth="7">
          <line x1="26" y1="70" x2="26" y2="24" stroke="#D4D4D8" />
          <line x1="74" y1="76" x2="74" y2="30" stroke="#D4D4D8" />
          <line x1="26" y1="24" x2="74" y2="76" stroke="#FF6B1A" strokeLinecap="round" />
        </g>
        <circle cx="26" cy="24" r="9" fill="#FF6B1A" />
        <circle cx="74" cy="76" r="9" fill="#FF6B1A" />
        <circle cx="26" cy="76" r="7.5" fill="none" stroke="#D4D4D8" strokeWidth="5" />
        <circle cx="74" cy="24" r="7.5" fill="none" stroke="#D4D4D8" strokeWidth="5" />
      </g>
    </svg>
  );
}

/**
 * Tile + live NEXUS text (+ "BY LIAV LAB" in the hero size). Always left-to-right so the brand
 * never mirrors in Hebrew. The text is live (not an image) so it follows the theme.
 */
export function BrandLockup({ size, className }: { size: LockupSize; className?: string }) {
  const t = useTranslations("brand");
  const s = SIZES[size];
  const hero = size === "hero";
  return (
    <span dir="ltr" className={cn("inline-flex items-center", hero ? "flex-col gap-3 text-center" : "gap-2.5", className)}>
      <BrandTile size={s.tile} />
      <span className={cn("flex flex-col", hero && "items-center gap-1.5")}>
        <span className="font-display leading-none font-bold text-text" style={{ fontSize: s.text, letterSpacing: s.tracking }}>
          {t("wordmark")}
        </span>
        {s.tagline && (
          <span className="text-accent-ink" style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.3em" }}>
            {t("byline")}
          </span>
        )}
      </span>
    </span>
  );
}
