"use client";

import type { BaseFoodView } from "@panel/core/nutrition-store";
import { useEffect, useMemo, useState } from "react";
import { withInstance } from "@/lib/instance";

// Shared foods are the same for everyone and change only with an import, so one that was seen
// once (in a search, a favorite, a recent) is not asked for again on this page load.
const seen = new Map<string, BaseFoodView>();

export function rememberBaseFoods(foods: readonly BaseFoodView[]): void {
  for (const food of foods) seen.set(food.id, food);
}

async function load(id: string, instanceId: string | null): Promise<void> {
  const response = await fetch(withInstance(`/api/v1/nutrition/base-foods/${id}`, instanceId));
  if (response.ok) rememberBaseFoods([(await response.json()) as BaseFoodView]);
}

/** The base foods with these ids, by id; the ones not seen yet arrive later (or never, if they cannot be loaded). */
export function useBaseFoods(ids: readonly (string | null)[], instanceId: string | null): ReadonlyMap<string, BaseFoodView> {
  const [version, setVersion] = useState(0);
  const key = [...new Set(ids.filter((id): id is string => id !== null))].sort().join(",");
  useEffect(() => {
    let live = true;
    const missing = key.split(",").filter((id) => id && !seen.has(id));
    if (missing.length > 0) {
      void Promise.allSettled(missing.map((id) => load(id, instanceId))).then(() => {
        if (live) setVersion((value) => value + 1);
      });
    }
    return () => {
      live = false;
    };
  }, [key, instanceId]);
  return useMemo(() => {
    void version;
    return new Map(key.split(",").flatMap((id) => {
      const food = seen.get(id);
      return food ? [[id, food] as const] : [];
    }));
  }, [key, version]);
}
