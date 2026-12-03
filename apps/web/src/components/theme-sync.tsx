"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";
import type { Theme } from "@/lib/theme";

/**
 * The saved theme of the signed-in user is the source of truth. next-themes also keeps a copy
 * in localStorage (so signed-out pages work); when that copy disagrees, for example after
 * changing the theme on another device, the server's value wins.
 */
export function ThemeSync({ theme }: { theme: Theme }) {
  const { setTheme } = useTheme();
  useEffect(() => {
    setTheme(theme);
  }, [theme, setTheme]);
  return null;
}
