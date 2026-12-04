"use client";

import type { CalendarState, EventView } from "@panel/core/calendar-store";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { withInstance } from "@/lib/instance";
import { useDisplayPrefs } from "@/components/display-prefs";
import { parseDateString, visibleRange, type CalendarViewMode, type Span } from "./date-utils";

/** An event with its times as local Date objects. */
export type CalendarEvent = Omit<EventView, "start" | "end"> & Span;

function toCalendarEvent(event: EventView): CalendarEvent {
  // All-day events are defined by dates, not moments: place them at local midnight.
  const allDay = event.allDay && event.startDate && event.endDate;
  return {
    ...event,
    start: allDay ? parseDateString(event.startDate!) : new Date(event.start),
    end: allDay ? parseDateString(event.endDate!) : new Date(event.end),
  };
}

// ----- remembered view mode -----

const VIEW_KEY = "panel.calendar.view";
const VIEWS: CalendarViewMode[] = ["month", "week", "day", "agenda"];
const viewListeners = new Set<() => void>();

function readView(): CalendarViewMode {
  try {
    const stored = localStorage.getItem(VIEW_KEY) as CalendarViewMode | null;
    if (stored && VIEWS.includes(stored)) return stored;
  } catch {
    // fall through to the default
  }
  // A month grid is too dense for a phone; start with the agenda there.
  return window.matchMedia("(max-width: 640px)").matches ? "agenda" : "month";
}

export function useViewMode(): [CalendarViewMode, (view: CalendarViewMode) => void] {
  const view = useSyncExternalStore(
    (listener) => {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },
    readView,
    () => "month" as CalendarViewMode,
  );
  const setView = useCallback((next: CalendarViewMode) => {
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // not remembered, still switches for this visit
    }
    viewListeners.forEach((listener) => listener());
  }, []);
  return [view, setView];
}

// ----- data -----

export type CalendarError = "needs_auth" | "read_only" | "not_connected" | "google_error" | "failed" | "network";

// Shared lists change under other people's hands, so the open page asks again every 10 s while the tab is visible (ADR-022).
const REFRESH_MS = 10_000;

export function useCalendar(initialState: CalendarState, view: CalendarViewMode, anchor: Date, instanceId: string | null) {
  const [state, setState] = useState(initialState);
  const [loaded, setLoaded] = useState<{ key: string; events: CalendarEvent[] } | null>(null);

  const { weekStart } = useDisplayPrefs();
  const { from, to } = useMemo(() => visibleRange(view, anchor, weekStart), [view, anchor, weekStart]);
  const rangeKey = `${from.getTime()}-${to.getTime()}`;
  // A failed sync ("error") is retried in the background and usually recovers on its own;
  // only an authorization Google no longer accepts means connecting again.
  const connected = state.account !== null && state.account.status !== "needs_auth";

  const loadEvents = useCallback(async () => {
    if (!connected) return;
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    try {
      const response = await fetch(withInstance(`/api/v1/calendar/events?${query}`, instanceId), { cache: "no-store" });
      if (!response.ok) return;
      const body = (await response.json()) as { events: EventView[] };
      setLoaded({ key: `${from.getTime()}-${to.getTime()}`, events: body.events.map(toCalendarEvent) });
    } catch {
      // keep what is on screen
    }
  }, [connected, from, to, instanceId]);

  const loadState = useCallback(async () => {
    try {
      const response = await fetch(withInstance("/api/v1/calendar", instanceId), { cache: "no-store" });
      if (response.ok) setState((await response.json()) as CalendarState);
    } catch {
      // keep the previous state
    }
  }, [instanceId]);

  useEffect(() => {
    const first = setTimeout(() => void loadEvents(), 0);
    const timer = setInterval(() => {
      if (document.hidden) return;
      void loadEvents();
      void loadState();
    }, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [loadEvents, loadState]);

  /** Runs a change against the API, then reloads. Returns an error code on failure. */
  const request = useCallback(
    async (method: string, path: string, body?: unknown): Promise<CalendarError | null> => {
      try {
        const response = await fetch(withInstance(`/api/v1/calendar${path}`, instanceId), {
          method,
          headers: body === undefined ? undefined : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) {
          const json = (await response.json().catch(() => ({}))) as { error?: CalendarError };
          await loadState();
          return !json.error || (json.error as string) === "internal_error" ? "failed" : json.error;
        }
        await Promise.all([loadState(), loadEvents()]);
        return null;
      } catch {
        return "network";
      }
    },
    [loadEvents, loadState, instanceId],
  );

  return {
    state,
    connected,
    // Events of another range are not shown under the new range's dates.
    events: loaded?.key === rangeKey ? loaded.events : null,
    request,
    range: { from, to },
  };
}

export type Calendar = ReturnType<typeof useCalendar>;
