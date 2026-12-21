"use client";

import type { BaseFoodView } from "@panel/core/nutrition-store";
import { useEffect, useState } from "react";

// The shared food database is the same for everyone and changes only when the seed runs,
// so one download per page load is enough; every dialog after the first reuses it.
let cached: BaseFoodView[] | null = null;
let pending: Promise<BaseFoodView[]> | null = null;

function load(): Promise<BaseFoodView[]> {
  pending ??= fetch("/api/v1/nutrition/base-foods")
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { foods: BaseFoodView[] };
      cached = body.foods;
      return body.foods;
    })
    .catch(() => {
      // Without it the dialog still offers saved, recent and built-in foods; try again next time.
      pending = null;
      return [];
    });
  return pending;
}

/** The base foods, or an empty list while they load (or when they could not be loaded). */
export function useBaseFoods(): BaseFoodView[] {
  const [foods, setFoods] = useState<BaseFoodView[]>(cached ?? []);
  useEffect(() => {
    if (cached) return;
    let live = true;
    void load().then((list) => {
      if (live) setFoods(list);
    });
    return () => {
      live = false;
    };
  }, []);
  return foods;
}
