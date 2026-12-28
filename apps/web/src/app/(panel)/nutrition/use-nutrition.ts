"use client";

import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { NutritionDay, NutritionReport } from "@panel/core/nutrition-store";
import { withInstance, canEdit, type InstanceView } from "@/lib/instance";
import { useCallback, useEffect, useRef, useState } from "react";

/** Refusals that have a message of their own. */
const EXPLAINED = ["implausible_weight", "unknown_weight"] as const;
export type MutationError = "network" | "failed" | "invalid" | (typeof EXPLAINED)[number];

/** 400 = the server understood and refuses the numbers, so trying again will not help. */
async function errorOf(response: Response): Promise<MutationError> {
  if (response.status !== 400) return "failed";
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return EXPLAINED.find((code) => code === body?.error) ?? "invalid";
}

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
        if (!response.ok) return await errorOf(response);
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

  // Saved meals are asked for only when a screen needs them (loadMeals), not with every day.
  const [meals, setMeals] = useState<SavedMealView[] | null>(null);
  const [mealsFailed, setMealsFailed] = useState(false);
  const latestMeals = useRef(0);

  /** Runs a request on saved meals and shows the list it answers with. */
  const mealRequest = useCallback(
    async (method: string, path: string, body?: unknown): Promise<MutationError | null> => {
      const request = ++latestMeals.current;
      try {
        const response = await fetch(withInstance(`${API}/meals${path}`, instanceId), {
          method,
          cache: "no-store",
          headers: body === undefined ? undefined : { "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) return await errorOf(response);
        const next = (await response.json()) as { meals: SavedMealView[] };
        if (request === latestMeals.current) {
          setMeals(next.meals);
          setMealsFailed(false);
        }
        return null;
      } catch {
        return "network";
      }
    },
    [instanceId],
  );

  const loadMeals = useCallback(async () => {
    if (await mealRequest("GET", "")) setMealsFailed(true);
  }, [mealRequest]);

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

  return { data, day, today: data.today, loading, load, mutate, meals, mealsFailed, loadMeals, mealRequest, readOnly: !canEdit(view), instanceId };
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

/** One request at a time from a form; `onDone` runs when it went through. */
export function useSubmit(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const run = async (request: Promise<MutationError | null>) => {
    setBusy(true);
    const result = await request;
    setBusy(false);
    setError(result);
    if (!result) onDone();
  };
  return { busy, error, run };
}
