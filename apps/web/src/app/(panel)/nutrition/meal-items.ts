import { mealFacts, perBasis, scaleExact, type Lang, type MealFacts, type Nutrients } from "@panel/core/nutrition";
import type { MealItemInput, SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import { chosenOption, toLog, type TypedAmount } from "./amounts";
import { fromMealItem, type Loggable } from "./loggable";

/** One food in the saved-meal editor. `amount` stays null until the user changes it. */
export interface DraftItem {
  key: number;
  food: Loggable;
  amount: TypedAmount | null;
  /** Typed or changed by hand here, not as the server keeps it. */
  typed?: boolean;
}

export const amountOf = (item: DraftItem): TypedAmount => item.amount ?? item.food.start;

const logOf = (item: DraftItem) => {
  const amount = amountOf(item);
  return toLog(item.food, amount.value, chosenOption(item.food.options, amount.id));
};

/**
 * The items of a saved meal as they are edited. Called again when a shared food arrives from
 * the server: it brings more units to choose from, and never loses what was typed (that lives in `amount`).
 */
export function itemsOf(meal: SavedMealView, foods: readonly FoodView[], bases: ReadonlyMap<string, BaseFoodView>, lang: Lang): DraftItem[] {
  return meal.items.map((item, key) => ({ key, food: fromMealItem(item, foods, (item.baseFoodId && bases.get(item.baseFoodId)) || null, lang), amount: null }));
}

/** What one item adds, not rounded; null without a usable amount. */
export function itemTotals(item: DraftItem): Nutrients | null {
  const log = logOf(item);
  return log && scaleExact(log.per, log.unit, log.amount);
}

/** The meal as it stands in the editor, by the same rules the server uses. Items without a usable amount are left out. */
export function draftFacts(items: readonly DraftItem[], portions: number, finalWeight: number | null): MealFacts {
  const parts = items.flatMap((item) => {
    const log = logOf(item);
    return log ? [{ ...scaleExact(log.per, log.unit, log.amount), grams: log.grams }] : [];
  });
  return mealFacts(parts, portions, finalWeight);
}

/** The same facts of a saved meal, as the server worked them out. */
export function savedFacts(meal: SavedMealView): MealFacts {
  return {
    totals: meal.exactTotals,
    perPortion: scaleExact(meal.exactTotals, "unit", 1 / meal.portions),
    per100: meal.per100,
    totalGrams: meal.totalGrams,
    portionGrams: meal.portionGrams,
    weightFromParts: meal.finalWeight === null,
    partsWithoutWeight: meal.itemsWithoutWeight,
  };
}

/** What to send; null while some amount is missing. The server takes a food's own values and ignores `per` then. */
export function mealItemInputs(items: readonly DraftItem[]): MealItemInput[] | null {
  const out: MealItemInput[] = [];
  for (const item of items) {
    const { food } = item;
    const typed = logOf(item);
    if (!typed) return null;
    // The server has no field for the weight of one hand-typed unit, so "2 of 60 g" is sent as 120 g: the meal's weight stays known.
    const weighed = item.typed && typed.unit === "unit" && typed.grams;
    const log = weighed ? { ...typed, amount: weighed, unit: "g" as const, unitLabel: null, unitKind: null, per: perBasis(scaleExact(typed.per, "unit", typed.amount), "g", weighed) } : typed;
    out.push({
      foodId: food.foodId,
      baseFoodId: food.baseFoodId,
      servingKey: log.servingKey,
      name: food.name,
      emoji: food.emoji,
      amount: log.amount,
      unit: log.unit,
      unitLabel: log.unitLabel,
      unitKind: log.unitKind,
      per: food.foodId || food.baseFoodId ? null : log.per,
    });
  }
  return out;
}
