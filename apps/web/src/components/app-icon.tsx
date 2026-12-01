"use client";

import type { AppIcon, AppIconSlug } from "@panel/core/app-icons";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Emoji } from "./emoji";

/** Where the web app serves each logo. The panel's own icon lives at /icon.svg. */
export function appIconUrl(slug: AppIconSlug): string {
  return slug === "home-panel" ? "/icon.svg" : `/app-icons/${slug}.svg`;
}

/**
 * The logo of the app a container runs, at a fixed size so rows line up.
 * Rendered with a plain <img> (an SVG there can never run scripts); a missing
 * file falls back to a box emoji. Decorative: the container name is the label.
 */
export function AppIconView({ icon, size = 28, className }: { icon: AppIcon; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size };

  if (icon.kind === "emoji" || broken) {
    return (
      <span aria-hidden style={box} className={cn("inline-flex shrink-0 items-center justify-center", className)}>
        <Emoji value={icon.kind === "emoji" ? icon.value : "📦"} className="w-auto" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image refuses SVG by default; these are local, tiny files.
    <img
      src={appIconUrl(icon.slug)}
      alt=""
      aria-hidden
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      style={box}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
