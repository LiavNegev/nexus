"use client";

import { useCallback, useSyncExternalStore } from "react";
import { pickOption, readView, subscribeView, writeView } from "@/lib/view-state";

const none = () => null;

/**
 * Like useState for a screen's mode (a tab, a filter, a switch), but the choice is saved in this
 * browser and is there again on the next visit. A saved choice that is not in `options` any more
 * shows the default. The server renders the default; the splash covers the swap on a full load.
 */
export function useRemembered<T extends string | number | boolean>(key: string, fallback: T, options: readonly T[]): [T, (next: T) => void] {
  const saved = useSyncExternalStore(subscribeView, () => readView(key), none);
  const set = useCallback((next: T) => writeView(key, String(next)), [key]);
  return [pickOption(saved, fallback, options), set];
}

const FLAG = [true, false] as const;
export const useRememberedFlag = (key: string, fallback: boolean) => useRemembered<boolean>(key, fallback, FLAG);

/**
 * A link may ask for a mode (`?list=`, `?tab=`). Once the user picks another one, the address must
 * stop asking, or a refresh would go back to the link's choice.
 */
export function dropUrlChoice(name: string): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(name)) return;
  url.searchParams.delete(name);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}
