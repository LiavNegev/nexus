"use client";

import { useEffect } from "react";

/**
 * Feeds the cursor glow (globals.css `.glow`): one pointer listener for the whole page that tells
 * the hovered `.glow` element where the pointer is, as CSS variables. One animation frame per
 * move at most, no React state, and only on devices with a real pointer (touch gets a static
 * glow while pressed, from CSS alone). Mounted once, in the panel layout.
 */
export function GlowTracker() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = (event.target as Element | null)?.closest<HTMLElement>(".glow");
        if (!element) return;
        const rect = element.getBoundingClientRect();
        element.style.setProperty("--mx", `${event.clientX - rect.left}px`);
        element.style.setProperty("--my", `${event.clientY - rect.top}px`);
      });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
