"use client";

import { foldForSearch, localized, searchWords } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { FoodHit } from "@panel/core/nutrition-search";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useLang } from "./format";
import { fromBase, fromOwn, fromRecent, type Loggable } from "./loggable";
import { Badge, BaseBadges, ErrorText, FoodDetail, IconButton, ItemRow, MealBadges, MealDetail, OffAttribution, useStars } from "./parts";
import { hitId, type FoodSearch } from "./use-food-search";
import type { Nutrition } from "./use-nutrition";

/** Whether every word is somewhere in the texts: the same rule as the search on the server. */
export function matchesFilter(query: string, texts: readonly (string | null | undefined)[]): boolean {
  const words = searchWords(query);
  const text = foldForSearch(texts.filter(Boolean).join(" "));
  return words.every((word) => text.includes(word));
}

const SHOWN = 8;

function Section({ title, count, children }: { title: string; count: number; children: (limit: number) => ReactNode }) {
  const t = useTranslations("nutrition");
  const [all, setAll] = useState(false);
  if (count === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="px-2 pt-2 pb-1 text-xs font-semibold text-muted">{title}</h3>
      <ul>{children(all ? count : SHOWN)}</ul>
      {!all && count > SHOWN && (
        <Button type="button" variant="ghost" className="h-11 px-2 text-text" onClick={() => setAll(true)}>
          {t("showAll", { count })}
        </Button>
      )}
    </section>
  );
}

/**
 * The food search used for logging and for building a saved meal. With nothing typed it offers
 * favorites, recent foods and (when `onMeal` is given) saved meals and recipes, those of `slot` first.
 */
export function FoodPicker({
  nutrition,
  search,
  onPick,
  onMeal,
  onLogMeal,
  slot,
  busy = false,
}: {
  nutrition: Nutrition;
  search: FoodSearch;
  onPick: (food: Loggable) => void;
  onMeal?: (meal: SavedMealView) => void;
  /** Logs a whole saved meal at once. */
  onLogMeal?: (meal: SavedMealView) => void;
  slot?: MealSlot;
  busy?: boolean;
}) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const stars = useStars(nutrition);
  const { foods, favorites, recent } = nutrition.data;
  const saved = onMeal ? (nutrition.meals ?? []) : [];
  const ofKind = (kind: SavedMealView["kind"]) => saved.filter((meal) => meal.kind === kind).sort((a, b) => Number(b.slot === slot) - Number(a.slot === slot));
  const meals = ofKind("meal");
  const recipes = ofKind("recipe");

  const ownRow = (food: FoodView, pick = fromOwn(food), badge = false) => (
    <ItemRow emoji={food.emoji} name={food.name} detail={<FoodDetail food={fromOwn(food)} />} badges={badge && <Badge>{t("mine")}</Badge>} onOpen={() => onPick(pick)} star={stars.ownStar(food)} />
  );
  const baseRow = (food: BaseFoodView, pick = fromBase(food, lang)) => {
    const name = localized(food.nameHe, food.nameEn, lang);
    return <ItemRow emoji={food.emoji} name={name} detail={<FoodDetail food={fromBase(food, lang)} brand={food.brand} />} badges={<BaseBadges food={food} lang={lang} />} onOpen={() => onPick(pick)} star={stars.baseStar(food, name)} />;
  };
  const mealRow = (meal: SavedMealView, onOpen = () => onMeal?.(meal), showKind = true) => (
    <ItemRow
      emoji={meal.emoji}
      name={meal.name}
      detail={<MealDetail meal={meal} />}
      badges={<MealBadges meal={meal} showKind={showKind} />}
      onOpen={onOpen}
      star={
        // A recipe is rarely eaten whole, so only a meal is logged in one tap.
        onLogMeal &&
        meal.kind === "meal" && (
          <IconButton label={t("saved.logWhole", { name: meal.name })} disabled={busy} onClick={() => onLogMeal(meal)}>
            <Plus aria-hidden className="size-5" />
          </IconButton>
        )
      }
    />
  );
  const mealList = (list: readonly SavedMealView[]) => list.map((meal) => <li key={meal.id}>{mealRow(meal, undefined, false)}</li>);
  const hitRow = (hit: FoodHit) => {
    if (hit.kind === "meal") return mealRow(saved.find((meal) => meal.id === hit.food.id) ?? hit.food);
    if (hit.kind === "base") return baseRow(hit.food);
    // The day's list is fresher: it knows about a star or an edit made after the search.
    const food = foods.find((item) => item.id === hit.food.id) ?? hit.food;
    return ownRow(food, fromOwn(food), true);
  };

  const starredOwn = foods.filter((food) => food.favorite);
  // A meal cannot be put inside another one; and until the meals are here, a recent one is not known.
  const recents = recent.filter((item) => !item.savedMealId || (onMeal && nutrition.meals));
  const searching = search.status !== "idle";

  return (
    <>
      <label className="relative block shrink-0">
        <span className="sr-only">{t("search")}</span>
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input type="search" autoFocus maxLength={100} enterKeyHint="search" autoComplete="off" value={search.query} onChange={(event) => search.setQuery(event.target.value)} placeholder={onMeal ? t("searchPlaceholder") : t("search")} className="h-11 ps-9" />
      </label>
      <p role="status" className="sr-only">
        {search.status === "loading" ? t("loading") : search.status === "ready" ? t("resultCount", { count: search.total }) : ""}
      </p>
      <ErrorText error={stars.error} />
      <div className="-mx-2 min-h-24 flex-1 overflow-y-auto" aria-busy={search.status === "loading"}>
        {!searching ? (
          <>
            <Section title={t("foods.mode.favorites")} count={starredOwn.length + favorites.length}>
              {(limit) => (
                <>
                  {starredOwn.slice(0, limit).map((food) => (
                    <li key={food.id}>{ownRow(food)}</li>
                  ))}
                  {favorites.slice(0, Math.max(0, limit - starredOwn.length)).map((food) => (
                    <li key={food.id}>{baseRow(food)}</li>
                  ))}
                </>
              )}
            </Section>
            <Section title={t("foods.mode.recent")} count={recents.length}>
              {(limit) =>
                recents.slice(0, limit).map((item, index) => {
                  const pick = fromRecent(item, foods, lang, saved);
                  if (pick.meal) return <li key={index}>{mealRow(pick.meal, () => onPick(pick))}</li>;
                  const own = item.foodId ? foods.find((food) => food.id === item.foodId) : undefined;
                  return <li key={index}>{item.base ? baseRow(item.base, pick) : own ? ownRow(own, pick) : <ItemRow emoji={pick.emoji} name={pick.name} detail={<FoodDetail food={pick} />} onOpen={() => onPick(pick)} />}</li>;
                })
              }
            </Section>
            <Section title={t("saved.title")} count={meals.length}>
              {(limit) => mealList(meals.slice(0, limit))}
            </Section>
            <Section title={t("foods.mode.recipes")} count={recipes.length}>
              {(limit) => mealList(recipes.slice(0, limit))}
            </Section>
            {onMeal && nutrition.mealsFailed && !nutrition.meals && <p className="px-2 py-3 text-sm text-danger">{t("saved.failed")}</p>}
            {starredOwn.length + favorites.length + recents.length + saved.length === 0 && <p className="px-2 py-3 text-sm text-muted">{t("nothingYet")}</p>}
            <p className="px-2 pt-2 text-xs text-muted">{t("searchHint")}</p>
          </>
        ) : search.status === "error" ? (
          <div className="flex flex-col items-start gap-2 px-2 py-3">
            <p role="alert" className="text-sm text-danger">
              {t("searchFailed")}
            </p>
            <Button type="button" variant="outline" onClick={search.retry}>
              {t("retry")}
            </Button>
          </div>
        ) : (
          <>
            {search.status === "loading" && (
              <p aria-hidden className="px-2 py-1 text-sm text-muted">
                {t("loading")}
              </p>
            )}
            <ul className={cn(search.status === "loading" && "opacity-60")}>
              {search.items.map((hit) => (
                <li key={hitId(hit)}>{hitRow(hit)}</li>
              ))}
            </ul>
            {search.status === "ready" && search.items.length === 0 && <p className="px-2 py-3 text-sm text-muted">{t("noResults")}</p>}
            {search.hasMore && (
              <div className="flex flex-col items-center gap-1 py-2">
                {search.more === "error" && (
                  <p role="alert" className="text-sm text-danger">
                    {t("searchFailed")}
                  </p>
                )}
                <Button type="button" variant="outline" disabled={search.more === "loading"} onClick={() => void search.loadMore()}>
                  {search.more === "loading" ? t("loadingMore") : t("loadMore")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <OffAttribution className="shrink-0" />
    </>
  );
}
