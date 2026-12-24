import { scaleExact, sumNutrients, ZERO, type Lang, type Nutrients } from "@panel/core/nutrition";
import type { MealItemInput, SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import { chosenOption, toLog, type TypedAmount } from "./amounts";
import { fromMealItem, type Loggable } from "./loggable";

/** One food in the saved-meal editor. `amount` stays null until the user changes it. */
export interface DraftItem {
  key: number;
  food: Loggable;
  amount: TypedAmount | null;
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

/** Totals of one portion; items without a usable amount count as nothing. */
export function portionTotals(items: readonly DraftItem[], portions: number): Nutrients | null {
  if (!(portions > 0)) return null;
  return sumNutrients(
    items.map((item) => {
      const log = logOf(item);
      if (!log) return ZERO;
      const total = scaleExact(log.per, log.unit, log.amount);
      return { calories: total.calories / portions, protein: total.protein / portions, carbs: total.carbs / portions, fat: total.fat / portions };
    }),
  );
}

/** What to send; null while some amount is missing. The server takes a food's own values and ignores `per` then. */
export function mealItemInputs(items: readonly DraftItem[]): MealItemInput[] | null {
  const out: MealItemInput[] = [];
  for (const { food, ...item } of items) {
    const log = logOf({ food, ...item });
    if (!log) return null;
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
