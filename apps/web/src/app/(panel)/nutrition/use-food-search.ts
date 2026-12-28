"use client";

import type { FoodHit, FoodSearchPage } from "@panel/core/nutrition-search";
import { useEffect, useRef, useState } from "react";
import { withInstance } from "@/lib/instance";
import { rememberBaseFoods } from "./base-food-cache";

const DEBOUNCE_MS = 200;

interface Result {
  query: string;
  attempt: number;
  items: FoodHit[];
  total: number;
  nextOffset: number | null;
  error: boolean;
}

export const hitId = (hit: FoodHit) => `${hit.kind}:${hit.food.id}`;

async function fetchPage(query: string, offset: number, withMeals: boolean, instanceId: string | null, signal: AbortSignal): Promise<FoodSearchPage> {
  const params = new URLSearchParams({ q: query, offset: String(offset), ...(withMeals ? { include: "meals" } : {}) });
  const response = await fetch(withInstance(`/api/v1/nutrition/search?${params}`, instanceId), { signal, cache: "no-store" });
  if (!response.ok) throw new Error(String(response.status));
  const page = (await response.json()) as FoodSearchPage;
  rememberBaseFoods(page.items.flatMap((hit) => (hit.kind === "base" ? [hit.food] : [])));
  return page;
}

/** Food search on the server, as the user types. Only the newest query may change the list. `withMeals` also finds saved meals and recipes. */
export function useFoodSearch(instanceId: string | null, withMeals = false) {
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const moreRequest = useRef<AbortController | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    moreRequest.current?.abort();
    if (!wanted) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchPage(wanted, 0, withMeals, instanceId, controller.signal)
        .then((page) => {
          if (controller.signal.aborted) return;
          setResult({ query: wanted, attempt, items: page.items, total: page.total, nextOffset: page.nextOffset, error: false });
          setMore("idle");
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ query: wanted, attempt, items: [], total: 0, nextOffset: null, error: true });
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, attempt, withMeals, instanceId]);

  const current = result?.query === wanted && result.attempt === attempt ? result : null;
  const status = !wanted ? ("idle" as const) : !current ? ("loading" as const) : current.error ? ("error" as const) : ("ready" as const);

  const loadMore = async () => {
    if (!current || current.nextOffset === null || more === "loading") return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setMore("loading");
    try {
      const page = await fetchPage(wanted, current.nextOffset, withMeals, instanceId, controller.signal);
      if (controller.signal.aborted) return setMore("idle");
      setResult((shown) => {
        if (!shown || shown.query !== wanted) return shown;
        // An own food saved in between shifts the pages; the same row must not come twice.
        const known = new Set(shown.items.map(hitId));
        return { ...shown, items: [...shown.items, ...page.items.filter((hit) => !known.has(hitId(hit)))], total: page.total, nextOffset: page.nextOffset };
      });
      setMore("idle");
    } catch {
      setMore(controller.signal.aborted ? "idle" : "error");
    }
  };

  return {
    query,
    setQuery,
    status,
    /** While the next answer is on its way, the previous one stays on screen. */
    items: status === "idle" ? [] : (result?.items ?? []),
    total: current?.total ?? 0,
    hasMore: current !== null && current.nextOffset !== null,
    more,
    loadMore,
    retry: () => setAttempt((value) => value + 1),
  };
}

export type FoodSearch = ReturnType<typeof useFoodSearch>;
