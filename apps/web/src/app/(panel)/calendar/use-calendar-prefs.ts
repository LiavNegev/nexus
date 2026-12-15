"use client";

import { useCallback, useSyncExternalStore } from "react";

// Two remembered toggles of the toolbar, kept in localStorage like the view mode.
const listeners = new Set<() => void>();

function useStoredFlag(key: string, fallback: boolean): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => {
      try {
        const stored = localStorage.getItem(key);
        return stored === null ? fallback : stored === "1";
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // not remembered, still switches for this visit
      }
      listeners.forEach((listener) => listener());
    },
    [key],
  );
  return [value, set];
}

/** "Hide routines": on by default, so real events are what the month shows first (the review's main complaint). */
export const useHideRoutines = () => useStoredFlag("panel.calendar.hideRoutines", true);
/** "Show tasks": on by default. */
export const useShowTasks = () => useStoredFlag("panel.calendar.showTasks", true);
