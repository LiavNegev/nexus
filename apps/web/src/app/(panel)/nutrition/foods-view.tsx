"use client";

import { addDays, localized } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { Copy, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Card, Input } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { FoodDialog, draftFromBase, draftFromTyped, type FoodDraft } from "./food-dialog";
import { matchesFilter } from "./food-picker";
import { useLang } from "./format";
import { fromBase, fromOwn, fromRecent } from "./loggable";
import { MealDialog } from "./meal-dialog";
import { BaseBadges, ConfirmDelete, ErrorText, FoodDetail, IconButton, ItemRow, MealDetail, MealSelect, OffAttribution, PillChoice, StarButton, useStars } from "./parts";
import type { MutationError, Nutrition } from "./use-nutrition";

type Mode = "foods" | "favorites" | "recent" | "meals";
const MODES: readonly Mode[] = ["foods", "favorites", "recent", "meals"];

type Open =
  | { kind: "food"; food: FoodView | null; draft?: FoodDraft }
  | { kind: "deleteFood"; food: FoodView }
  | { kind: "meal"; meal: SavedMealView | null }
  | { kind: "deleteMeal"; meal: SavedMealView };

/** The meal people are most likely having now; only the first suggestion. */
function mealNow(): MealSlot {
  const hour = new Date().getHours();
  return hour >= 4 && hour < 11 ? "breakfast" : hour >= 11 && hour < 16 ? "lunch" : hour >= 18 && hour < 23 ? "dinner" : "snack";
}

export function FoodsView({ nutrition }: { nutrition: Nutrition }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const format = useFormatter();
  const stars = useStars(nutrition);
  const [mode, setMode] = useRemembered<Mode>("nutrition.foods", "foods", MODES);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Open | null>(null);
  const [slot, setSlot] = useState<MealSlot>(mealNow);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const [notice, setNotice] = useState("");
  const { readOnly, loadMeals, day, today } = nutrition;
  const { foods, favorites, recent } = nutrition.data;
  useEffect(() => {
    void loadMeals();
  }, [loadMeals]);

  const run = async (request: Promise<MutationError | null>, done = "") => {
    setBusy(true);
    setNotice("");
    const result = await request;
    setBusy(false);
    setError(result);
    if (!result) setNotice(done);
  };
  // The server takes names of up to 200 characters.
  const copyName = (name: string) => t("foods.copyName", { name: name.slice(0, 180) });

  const ownRow = (food: FoodView) => (
    <ItemRow
      emoji={food.emoji}
      name={food.name}
      detail={<FoodDetail food={fromOwn(food)} />}
      onOpen={readOnly ? undefined : () => setOpen({ kind: "food", food })}
      star={stars.ownStar(food)}
      actions={
        !readOnly && (
          <>
            <IconButton label={t("foods.editNamed", { name: food.name })} onClick={() => setOpen({ kind: "food", food })}>
              <Pencil aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={t("foods.duplicate", { name: food.name })} disabled={busy} onClick={() => void run(nutrition.mutate("POST", `/foods/${food.id}/duplicate`, { name: copyName(food.name) }))}>
              <Copy aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={t("foods.deleteNamed", { name: food.name })} className="hover:text-danger" onClick={() => setOpen({ kind: "deleteFood", food })}>
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </>
        )
      }
    />
  );
  const copyButton = (name: string, draft: () => FoodDraft) =>
    !readOnly && (
      <IconButton label={t("foods.saveCopy", { name })} onClick={() => setOpen({ kind: "food", food: null, draft: draft() })}>
        <Copy aria-hidden className="size-4" />
      </IconButton>
    );
  const baseRow = (food: BaseFoodView) => {
    const name = localized(food.nameHe, food.nameEn, lang);
    return <ItemRow emoji={food.emoji} name={name} detail={<FoodDetail food={fromBase(food, lang)} brand={food.brand} />} badges={<BaseBadges food={food} lang={lang} />} star={stars.baseStar(food, name)} actions={copyButton(name, () => draftFromBase(food, lang))} />;
  };
  const mealRow = (meal: SavedMealView) => (
    <ItemRow
      emoji={meal.emoji}
      name={meal.name}
      detail={<MealDetail meal={meal} />}
      onOpen={readOnly ? undefined : () => setOpen({ kind: "meal", meal })}
      star={!readOnly && <StarButton name={meal.name} on={meal.favorite} onToggle={(favorite) => void run(nutrition.mealRequest("PATCH", `/${meal.id}`, { favorite }))} />}
      actions={
        !readOnly && (
          <>
            <IconButton
              label={`${t("saved.logOne", { name: meal.name })}: ${t(`meals.${slot}`)}`}
              disabled={busy}
              className="text-text"
              onClick={() => void run(nutrition.mutate("POST", `/meals/${meal.id}/log`, { day, meal: slot, portions: 1 }), t("saved.logged", { name: meal.name, meal: t(`meals.${slot}`) }))}
            >
              <Plus aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={t("foods.editNamed", { name: meal.name })} onClick={() => setOpen({ kind: "meal", meal })}>
              <Pencil aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={t("foods.duplicate", { name: meal.name })} disabled={busy} onClick={() => void run(nutrition.mealRequest("POST", `/${meal.id}/duplicate`, { name: copyName(meal.name) }))}>
              <Copy aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={t("foods.deleteNamed", { name: meal.name })} className="hover:text-danger" onClick={() => setOpen({ kind: "deleteMeal", meal })}>
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </>
        )
      }
    />
  );

  const ownMatches = (food: FoodView) => matchesFilter(filter, [food.name, food.altName, food.barcode]);
  const baseMatches = (food: BaseFoodView) => matchesFilter(filter, [food.nameHe, food.nameEn, food.brand, food.barcode]);
  const mealMatches = (meal: SavedMealView) => matchesFilter(filter, [meal.name]);
  const meals = nutrition.meals;

  /** Everything of the mode (to tell "nothing yet" from "nothing matches") and the rows that match. */
  const lists: Record<Mode, { all: number; empty: string; rows: { key: string; row: ReactNode }[] }> = {
    foods: { all: foods.length, empty: t("foods.empty"), rows: foods.filter(ownMatches).map((food) => ({ key: food.id, row: ownRow(food) })) },
    favorites: {
      all: foods.filter((food) => food.favorite).length + favorites.length + (meals ?? []).filter((meal) => meal.favorite).length,
      empty: t("foods.emptyFavorites"),
      rows: [
        ...foods.filter((food) => food.favorite && ownMatches(food)).map((food) => ({ key: food.id, row: ownRow(food) })),
        ...favorites.filter(baseMatches).map((food) => ({ key: food.id, row: baseRow(food) })),
        ...(meals ?? []).filter((meal) => meal.favorite && mealMatches(meal)).map((meal) => ({ key: meal.id, row: mealRow(meal) })),
      ],
    },
    recent: {
      all: recent.length,
      empty: t("foods.emptyRecent"),
      rows: recent.flatMap((item, index) => {
        const key = `r${index}`;
        const own = foods.find((food) => food.id === item.foodId);
        if (own) return ownMatches(own) ? [{ key, row: ownRow(own) }] : [];
        if (item.base) return baseMatches(item.base) ? [{ key, row: baseRow(item.base) }] : [];
        const saved = item.savedMealId ? meals?.find((meal) => meal.id === item.savedMealId) : undefined;
        if (saved) return mealMatches(saved) ? [{ key, row: mealRow(saved) }] : [];
        const food = fromRecent(item, foods, lang);
        if (!matchesFilter(filter, [food.name])) return [];
        return [{ key, row: <ItemRow emoji={food.emoji} name={food.name} detail={<FoodDetail food={food} />} actions={!item.savedMealId && copyButton(food.name, () => draftFromTyped(food, item.lastAmount))} /> }];
      }),
    },
    meals: { all: meals?.length ?? 0, empty: meals ? t("saved.empty") : nutrition.mealsFailed ? t("saved.failed") : t("loading"), rows: (meals ?? []).filter(mealMatches).map((meal) => ({ key: meal.id, row: mealRow(meal) })) },
  };
  const list = lists[mode];
  const dayName = day === today ? t("today") : day === addDays(today, -1) ? t("yesterday") : format.dateTime(new Date(`${day}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t("foods.hint")}</p>
        {!readOnly && (
          <Button onClick={() => setOpen(mode === "meals" ? { kind: "meal", meal: null } : { kind: "food", food: null })}>
            <Plus aria-hidden className="size-4" />
            {mode === "meals" ? t("saved.new") : t("foods.new")}
          </Button>
        )}
      </div>
      <PillChoice hideLabel label={t("foods.mode.label")} value={mode} options={MODES.map((value) => ({ value, label: t(`foods.mode.${value}`) }))} onChange={setMode} />
      <label className="relative block">
        <span className="sr-only">{t("foods.filter")}</span>
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input type="search" autoComplete="off" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("foods.filter")} className="ps-9" />
      </label>
      {mode === "meals" && !readOnly && list.all > 0 && <MealSelect label={t("saved.logToDay", { day: dayName })} value={slot} onChange={setSlot} />}
      <ErrorText error={error ?? stars.error} />
      <p role="status" className="text-sm text-muted empty:hidden">
        {notice}
      </p>
      {list.rows.length === 0 ? (
        <Card className="text-sm text-muted">{list.all > 0 ? t("foods.noMatch") : list.empty}</Card>
      ) : (
        <Card className="p-2">
          <ul className="divide-y divide-border">
            {list.rows.map((item) => (
              <li key={item.key} className="py-1">
                {item.row}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <OffAttribution />

      {open?.kind === "food" && <FoodDialog nutrition={nutrition} food={open.food} draft={open.draft} onClose={() => setOpen(null)} />}
      {open?.kind === "meal" && <MealDialog nutrition={nutrition} meal={open.meal} onClose={() => setOpen(null)} />}
      {open?.kind === "deleteFood" && (
        <ConfirmDelete title={t("foods.deleteTitle", { name: open.food.name })} text={t("foods.deleteText")} onConfirm={() => nutrition.mutate("DELETE", `/foods/${open.food.id}`)} onClose={() => setOpen(null)} />
      )}
      {open?.kind === "deleteMeal" && (
        <ConfirmDelete title={t("foods.deleteTitle", { name: open.meal.name })} text={t("saved.deleteText")} onConfirm={() => nutrition.mealRequest("DELETE", `/${open.meal.id}`)} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
