"use client";

import { addDays, localized } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { Copy, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Card, Input } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { FoodDialog, draftFromBase, draftFromTyped, type FoodDraft } from "./food-dialog";
import { matchesFilter } from "./food-picker";
import { mealNow, useLang } from "./format";
import { fromBase, fromMeal, fromOwn, fromRecent, type Loggable } from "./loggable";
import { LogStep } from "./log-step";
import { MealDialog } from "./meal-dialog";
import { MealSheet } from "./meal-view";
import { BaseBadges, ConfirmDelete, ErrorText, FoodDetail, ItemRow, MealBadges, MealDetail, Modal, OffAttribution, PillChoice, SHEET, StarButton, useStars } from "./parts";
import type { MutationError, Nutrition } from "./use-nutrition";

type Mode = "foods" | "favorites" | "recent" | "meals" | "recipes";
const MODES: readonly Mode[] = ["foods", "favorites", "recent", "meals", "recipes"];

/** Own foods and meals are kept by id, so a screen that comes back after an edit shows the new values. */
type Open =
  | { kind: "own"; id: string }
  | { kind: "other"; food: Loggable; copy: FoodDraft | null }
  | { kind: "meal"; id: string }
  | { kind: "logMeal"; id: string }
  | { kind: "editFood"; food: FoodView | null; draft?: FoodDraft }
  | { kind: "editMeal"; meal: SavedMealView | null; as: SavedMealView["kind"] }
  | { kind: "deleteFood"; food: FoodView }
  | { kind: "deleteMeal"; meal: SavedMealView };

export function FoodsView({ nutrition }: { nutrition: Nutrition }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const format = useFormatter();
  const titleId = useId();
  const stars = useStars(nutrition);
  const [mode, setMode] = useRemembered<Mode>("nutrition.foods", "foods", MODES);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const [notice, setNotice] = useState("");
  const { readOnly, loadMeals, day, today } = nutrition;
  const { foods, favorites, recent } = nutrition.data;
  useEffect(() => {
    void loadMeals();
  }, [loadMeals]);

  const close = () => setOpen(null);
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
  const duplicate = (name: string, request: Promise<MutationError | null>) => {
    close();
    void run(request, t("foods.copied", { name }));
  };
  const show = (next: Open) => (readOnly ? undefined : () => setOpen(next));

  const ownRow = (food: FoodView) => <ItemRow emoji={food.emoji} name={food.name} detail={<FoodDetail food={fromOwn(food)} />} onOpen={show({ kind: "own", id: food.id })} star={stars.ownStar(food)} />;
  const baseRow = (food: BaseFoodView, pick = fromBase(food, lang)) => {
    const name = localized(food.nameHe, food.nameEn, lang);
    return <ItemRow emoji={food.emoji} name={name} detail={<FoodDetail food={pick} brand={food.brand} />} badges={<BaseBadges food={food} lang={lang} />} onOpen={show({ kind: "other", food: pick, copy: draftFromBase(food, lang) })} star={stars.baseStar(food, name)} />;
  };
  const mealRow = (meal: SavedMealView, showKind = true) => (
    <ItemRow
      emoji={meal.emoji}
      name={meal.name}
      detail={<MealDetail meal={meal} />}
      badges={<MealBadges meal={meal} showKind={showKind} />}
      onOpen={show({ kind: "meal", id: meal.id })}
      star={!readOnly && <StarButton name={meal.name} on={meal.favorite} onToggle={(favorite) => void run(nutrition.mealRequest("PATCH", `/${meal.id}`, { favorite }))} />}
    />
  );

  const ownMatches = (food: FoodView) => matchesFilter(filter, [food.name, food.altName, food.barcode]);
  const baseMatches = (food: BaseFoodView) => matchesFilter(filter, [food.nameHe, food.nameEn, food.brand, food.barcode]);
  const mealMatches = (meal: SavedMealView) => matchesFilter(filter, [meal.name]);
  const meals = nutrition.meals;
  const mealList = (kind: SavedMealView["kind"], empty: string) => {
    const all = (meals ?? []).filter((meal) => meal.kind === kind);
    return { all: all.length, empty: meals ? empty : nutrition.mealsFailed ? t("saved.failed") : t("loading"), rows: all.filter(mealMatches).map((meal) => ({ key: meal.id, row: mealRow(meal, false) })) };
  };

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
        if (item.base) return baseMatches(item.base) ? [{ key, row: baseRow(item.base, fromRecent(item, foods, lang)) }] : [];
        const saved = item.savedMealId ? meals?.find((meal) => meal.id === item.savedMealId) : undefined;
        if (saved) return mealMatches(saved) ? [{ key, row: mealRow(saved) }] : [];
        const food = fromRecent(item, foods, lang);
        if (!matchesFilter(filter, [food.name])) return [];
        return [{ key, row: <ItemRow emoji={food.emoji} name={food.name} detail={<FoodDetail food={food} />} onOpen={show({ kind: "other", food, copy: item.savedMealId ? null : draftFromTyped(food, item.lastAmount) })} /> }];
      }),
    },
    meals: mealList("meal", t("saved.empty")),
    recipes: mealList("recipe", t("saved.emptyRecipes")),
  };
  const list = lists[mode];
  const dayName = day === today ? t("today") : day === addDays(today, -1) ? t("yesterday") : format.dateTime(new Date(`${day}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });

  const create: Open = mode === "meals" || mode === "recipes" ? { kind: "editMeal", meal: null, as: mode === "meals" ? "meal" : "recipe" } : { kind: "editFood", food: null };

  const ownOpen = open?.kind === "own" ? foods.find((food) => food.id === open.id) : undefined;
  const mealOpen = open?.kind === "meal" || open?.kind === "logMeal" ? meals?.find((meal) => meal.id === open.id) : undefined;
  const logged = (name: string) => (meal: MealSlot) => {
    close();
    setError(null);
    setNotice(t("saved.logged", { name, meal: t(`meals.${meal}`) }));
  };
  const shared = { nutrition, titleId, onClose: close };
  const logging = { ...shared, meal: mealNow(), mealLabel: t("saved.logToDay", { day: dayName }) };
  const editButton = (onClick: () => void) => (
    <Button type="button" variant="outline" className="h-12" onClick={onClick}>
      <Pencil aria-hidden className="size-4" />
      {t("edit")}
    </Button>
  );
  const manage = (onCopy: () => void, onDelete: () => void) => (
    <div className="flex justify-between gap-2 border-t border-border pt-3">
      <Button type="button" variant="ghost" className="h-11 px-2 text-text" disabled={busy} onClick={onCopy}>
        <Copy aria-hidden className="size-4" />
        {t("foods.duplicate")}
      </Button>
      <Button type="button" variant="ghost" className="h-11 px-2 text-danger" disabled={busy} onClick={onDelete}>
        <Trash2 aria-hidden className="size-4" />
        {t("delete")}
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t("foods.hint")}</p>
        {!readOnly && (
          <Button className="h-11" onClick={() => setOpen(create)}>
            <Plus aria-hidden className="size-4" />
            {mode === "meals" ? t("saved.new") : mode === "recipes" ? t("saved.newRecipe") : t("foods.new")}
          </Button>
        )}
      </div>
      <PillChoice hideLabel label={t("foods.mode.label")} value={mode} options={MODES.map((value) => ({ value, label: t(`foods.mode.${value}`) }))} onChange={setMode} />
      <label className="relative block">
        <span className="sr-only">{t("foods.filter")}</span>
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input type="search" autoComplete="off" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("foods.filter")} className="h-11 ps-9" />
      </label>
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

      {ownOpen && (
        <Modal labelledBy={titleId} onClose={close} className={SHEET}>
          <LogStep
            {...logging}
            food={fromOwn(ownOpen)}
            onDone={logged(ownOpen.name)}
            footer={editButton(() => setOpen({ kind: "editFood", food: ownOpen }))}
            more={manage(
              () => duplicate(ownOpen.name, nutrition.mutate("POST", `/foods/${ownOpen.id}/duplicate`, { name: copyName(ownOpen.name) })),
              () => setOpen({ kind: "deleteFood", food: ownOpen }),
            )}
          />
        </Modal>
      )}
      {open?.kind === "other" && (
        <Modal labelledBy={titleId} onClose={close} className={SHEET}>
          <LogStep
            {...logging}
            food={open.food}
            onDone={logged(open.food.name)}
            more={
              open.copy && (
                <Button type="button" variant="ghost" className="h-11 shrink-0 self-start px-2 text-text" onClick={() => setOpen({ kind: "editFood", food: null, draft: open.copy! })}>
                  <Copy aria-hidden className="size-4" />
                  {t("foods.saveCopy")}
                </Button>
              )
            }
          />
        </Modal>
      )}
      {mealOpen && (
        <Modal labelledBy={titleId} onClose={close} className={SHEET}>
          {open?.kind === "logMeal" ? (
            <LogStep {...logging} food={fromMeal(mealOpen)} onBack={() => setOpen({ kind: "meal", id: mealOpen.id })} onDone={logged(mealOpen.name)} />
          ) : (
            <MealSheet
              {...shared}
              meal={mealOpen}
              onSubmit={() => setOpen({ kind: "logMeal", id: mealOpen.id })}
              footer={
                <>
                  {editButton(() => setOpen({ kind: "editMeal", meal: mealOpen, as: mealOpen.kind }))}
                  <Button type="submit" className="h-12 min-w-0 flex-1">
                    <Plus aria-hidden className="size-4" />
                    {t("addToLog")}
                  </Button>
                </>
              }
              more={manage(
                () => duplicate(mealOpen.name, nutrition.mealRequest("POST", `/${mealOpen.id}/duplicate`, { name: copyName(mealOpen.name) })),
                () => setOpen({ kind: "deleteMeal", meal: mealOpen }),
              )}
            />
          )}
        </Modal>
      )}
      {open?.kind === "editFood" && <FoodDialog nutrition={nutrition} food={open.food} draft={open.draft} onClose={() => setOpen(open.food && { kind: "own", id: open.food.id })} />}
      {open?.kind === "editMeal" && <MealDialog nutrition={nutrition} meal={open.meal} kind={open.as} onClose={() => setOpen(open.meal && { kind: "meal", id: open.meal.id })} />}
      {open?.kind === "deleteFood" && (
        <ConfirmDelete title={t("foods.deleteTitle", { name: open.food.name })} text={t("foods.deleteText")} onConfirm={() => nutrition.mutate("DELETE", `/foods/${open.food.id}`)} onClose={() => setOpen({ kind: "own", id: open.food.id })} />
      )}
      {open?.kind === "deleteMeal" && (
        <ConfirmDelete title={t("foods.deleteTitle", { name: open.meal.name })} text={t("saved.deleteText")} onConfirm={() => nutrition.mealRequest("DELETE", `/${open.meal.id}`)} onClose={() => setOpen({ kind: "meal", id: open.meal.id })} />
      )}
    </div>
  );
}
