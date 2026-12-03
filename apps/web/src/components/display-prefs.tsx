"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * The person's display preferences (Settings > Display, ADR-021), read from the session in the
 * panel layout and handed to client components here. Saving a change refreshes the page
 * (router.refresh()), which re-renders the layout with the new values.
 */

export interface DisplayPrefs {
  timeFormat: "24h" | "12h";
  dateFormat: "dmy" | "mdy" | "ymd";
  /** First day of the week in calendars. */
  weekStart: "sunday" | "monday";
}

/** What anyone gets outside the panel layout (and what the database defaults to). */
export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = { timeFormat: "24h", dateFormat: "dmy", weekStart: "sunday" };

const DisplayPrefsContext = createContext<DisplayPrefs>(DEFAULT_DISPLAY_PREFS);

export function DisplayPrefsProvider({ value, children }: { value: DisplayPrefs; children: ReactNode }) {
  return <DisplayPrefsContext.Provider value={value}>{children}</DisplayPrefsContext.Provider>;
}

export const useDisplayPrefs = () => useContext(DisplayPrefsContext);
