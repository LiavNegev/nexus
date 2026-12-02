"use client";

import type { NutritionDay, NutritionReport } from "@panel/core/nutrition-store";
import { withInstance, canEdit, type InstanceView } from "@/lib/instance";
import { useCallback, useEffect, useRef, useState } from "react";

export type MutationError = "network" | "failed";

const API = "/api/v1/nutrition";

/**
 * The day on screen, kept fresh. `day` is the day the user is on (it moves at once when
 * they step through days); `data` is the last answer. Every change answers with a day,
 * and only the newest request may change the screen.
 */
export function useNutrition(initial: NutritionDay, view: InstanceView) {
  const instanceId = view.instanceId;
  const [data, setData] = useState(initial);
  const [day, setDayState] = useState(initial.day);
  const [loading, setLoading] = useState(false);
  const dayRef = useRef(initial.day);
  const latest = useRef(0);
  const shownToday = useRef(initial.today);

  const setDay = useCallback((value: string) => {
    dayRef.current = value;
    setDayState(value);
  }, []);

  const apply = useCallback(
    (next: NutritionDay) => {
      shownToday.current = next.today;
      setData(next);
      setDay(next.day);
    },
    [setDay],
  );

  /** Shows a day; without one, today as the server sees it. */
  const load = useCallback(
    async (target?: string) => {
      const request = ++latest.current;
      if (target) setDay(target);
      setLoading(true);
      try {
        const response = await fetch(withInstance(target ? `${API}?day=${target}` : API, instanceId), { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as NutritionDay;
        if (request === latest.current) apply(next);
      } catch {
        // Back to the day whose numbers are on screen, so a change is never logged to a day not shown.
        if (request === latest.current) setDay(data.day);
      } finally {
        if (request === latest.current) setLoading(false);
      }
    },
    [apply, data.day, setDay, instanceId],
  );

  /** Runs a change and shows the day it answers with. */
  const mutate = useCallback(
    async (method: string, path: string, body?: unknown): Promise<MutationError | null> => {
      const request = ++latest.current;
      const separator = path.includes("?") ? "&" : "?";
      try {
        const response = await fetch(withInstance(`${API}${path}${separator}day=${dayRef.current}`, instanceId), {
          method,
          headers: body === undefined ? undefined : { "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) return "failed";
        const next = (await response.json()) as NutritionDay;
        if (request === latest.current) apply(next);
        return null;
      } catch {
        return "network";
      } finally {
        if (request === latest.current) setLoading(false);
      }
    },
    [apply, instanceId],
  );

  // Back to the tab later (the phone in the morning): pick up what was logged elsewhere,
  // and when the screen was on "today" and the date has changed, move to the new today.
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) return;
      void load(dayRef.current === shownToday.current ? undefined : dayRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  return { data, day, today: data.today, loading, load, mutate, readOnly: !canEdit(view), instanceId };
}

export type Nutrition = ReturnType<typeof useNutrition>;

/** Statistics for a range; null while the range's answer has not arrived. */
export function useReport(days: number, instanceId: string | null) {
  // Each answer remembers its range, so switching ranges never shows the old numbers.
  const [state, setState] = useState<{ days: number; report: NutritionReport | null; error: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(withInstance(`${API}/stats?days=${days}`, instanceId), { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const report = (await response.json()) as NutritionReport;
        if (!cancelled) setState({ days, report, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ days, report: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [days, instanceId]);
  const current = state?.days === days ? state : null;
  return { report: current?.report ?? null, error: current?.error ?? false };
}
