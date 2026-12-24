import { localized, perBasis, type Lang, type Nutrients } from "@panel/core/nutrition";
import { BUILTIN_FOODS } from "@panel/core/nutrition-foods";
import type { MealItemView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, EntryView, FoodView, RecentFood } from "@panel/core/nutrition-store";
import type { FoodUnit, UnitKind } from "@panel/db/schema";
import { baseOptions, measureOptions, optionsFor, ownLabel, servingId, startAmount, type AmountOption, type Countable, type LoggedAmount, type TypedAmount } from "./amounts";
import { entryText } from "./entry-text";

/** Anything an amount can be chosen for: an own food, a shared one, or values typed once. */
export interface Loggable extends Countable {
  name: string;
  emoji: string | null;
  /** Per 100 g/ml or per one unit, following `unit`. */
  per: Nutrients;
  options: AmountOption[];
  /** The amount offered first. */
  start: TypedAmount;
  foodId: string | null;
  baseFoodId: string | null;
  /** The whole shared food, when at hand (its source has to be shown). */
  base: BaseFoodView | null;
  builtinKey: string | null;
}

const values = (n: Nutrients): Nutrients => ({ calories: n.calories, protein: n.protein, carbs: n.carbs, fat: n.fat });

export function fromOwn(food: FoodView): Loggable {
  const countable = { unit: food.unit, unitKind: food.unitKind, unitLabel: food.unitLabel, unitWeight: food.unitWeight };
  const options = optionsFor(countable);
  return { ...countable, name: food.name, emoji: food.emoji, per: values(food), options, start: startAmount(food.serving, food.unit, options), foodId: food.id, baseFoodId: null, base: null, builtinKey: null };
}

export function fromBase(food: BaseFoodView, lang: Lang): Loggable {
  const options = baseOptions(food, lang);
  const first = options[0]!;
  return {
    unit: "g",
    unitKind: null,
    unitLabel: null,
    unitWeight: null,
    name: localized(food.nameHe, food.nameEn, lang),
    emoji: food.emoji,
    per: food.per100,
    options,
    start: first.servingKey ? { value: "1", id: first.id } : { value: "100", id: "g" },
    foodId: null,
    baseFoodId: food.id,
    base: food,
    builtinKey: null,
  };
}

/** The food opening on an earlier amount; null when it can no longer be counted that way. */
function startAgain(food: Loggable, amount: number, unit: FoodUnit, servingKey: string | null): Loggable | null {
  const start = startAmount(amount, unit, food.options, servingKey);
  const option = food.options.find((item) => item.id === start.id);
  if (!option || (servingKey !== null && option.servingKey !== servingKey)) return null;
  return { ...food, start };
}

/** Something counted only the way it was logged, with the values it had then. */
function snapshot(
  row: { name: string; emoji: string | null; unit: FoodUnit; unitKind: UnitKind | null; unitLabel: string | null; names?: EntryView["names"]; unitLabels?: EntryView["unitLabels"]; servingKey: string | null },
  per: Nutrients,
  amount: number,
  weight: number | null,
  lang: Lang,
  refs: { foodId: string | null; baseFoodId: string | null; builtinKey: string | null },
): Loggable {
  const text = entryText(row, lang);
  const countable = { unit: row.unit, unitKind: row.unitKind, unitLabel: text.unitLabel, unitWeight: weight };
  const key = refs.baseFoodId && row.unit === "unit" ? row.servingKey : null;
  const options: AmountOption[] = key
    ? [{ id: servingId(key), unit: "serving", label: text.unitLabel, grams: weight, servingKey: key }, ...(weight ? measureOptions("g") : [])]
    : refs.baseFoodId
      ? measureOptions("g")
      : optionsFor(countable);
  return { ...countable, name: text.name, emoji: row.emoji, per, options, start: startAmount(amount, row.unit, options, key), base: null, ...refs };
}

/** A recent food opens on the amount used last time, with its food's current values: the server logs with those. */
export function fromRecent(recent: RecentFood, foods: readonly FoodView[], lang: Lang): Loggable {
  if (recent.base) {
    const food = fromBase(recent.base, lang);
    return startAgain(food, recent.lastAmount, recent.unit, recent.servingKey) ?? food;
  }
  const own = recent.foodId ? foods.find((food) => food.id === recent.foodId) : undefined;
  // Counted another way since, with no weight to convert by: the old values still log it.
  const again = own && startAgain(fromOwn(own), recent.lastAmount, recent.unit, null);
  if (again) return again;
  const builtin = recent.builtinKey ? BUILTIN_FOODS.find((food) => food.key === recent.builtinKey) : undefined;
  const per = builtin && builtin.unit === recent.unit ? values(builtin) : values(recent);
  const row = builtin ? { ...recent, unitLabel: recent.unit === "unit" ? (builtin.unitLabel?.[lang] ?? recent.unitLabel) : null } : recent;
  return snapshot(row, per, recent.lastAmount, null, lang, { foodId: recent.foodId, baseFoodId: recent.baseFoodId, builtinKey: recent.foodId || recent.baseFoodId ? null : recent.builtinKey });
}

/** An item of a saved meal. Its food's current values when it is at hand, else the saved ones. */
export function fromMealItem(item: MealItemView, foods: readonly FoodView[], base: BaseFoodView | null, lang: Lang): Loggable {
  const shared = base && base.id === item.baseFoodId ? base : null;
  const own = item.foodId ? foods.find((food) => food.id === item.foodId) : undefined;
  const food = shared ? fromBase(shared, lang) : own ? fromOwn(own) : null;
  const current = food && startAgain(food, item.amount, item.unit, shared ? item.servingKey : null);
  if (current) return current;
  // The food is there but not in this unit any more: the server would refuse it, so the item
  // stands alone with the values it was saved with.
  const refs = food ? { foodId: null, baseFoodId: null } : { foodId: item.foodId, baseFoodId: item.baseFoodId };
  return snapshot(item, perBasis(item, item.unit, item.amount), item.amount, item.servingGrams, lang, { ...refs, builtinKey: null });
}

/**
 * A logged entry. The values are always its own (the food may have changed since); only the
 * ways to count it come from the food.
 */
export function fromEntry(entry: EntryView, foods: readonly FoodView[], base: BaseFoodView | null, lang: Lang): Loggable {
  const own = entry.foodId ? foods.find((food) => food.id === entry.foodId) : undefined;
  // A weight entry does not say what one unit of the food is called; the food does.
  const row = own && entry.unit !== "unit" ? { ...entry, unitKind: own.unitKind, unitLabel: ownLabel(own.unitKind, own.unitLabel) } : entry;
  const food = snapshot(row, perBasis(entry, entry.unit, entry.amount), entry.amount, entry.servingGrams, lang, { foodId: entry.foodId, baseFoodId: entry.baseFoodId, builtinKey: entry.builtinKey });
  if (base && base.id === entry.baseFoodId) {
    const offered = baseOptions(base, lang);
    // The serving it was logged with stays, even if the source has dropped or reweighed it.
    const kept = food.options.filter((option) => option.servingKey !== null);
    if (entry.unit !== "unit" || entry.servingGrams) food.options = [...kept, ...offered.filter((option) => !kept.some((item) => item.id === option.id))];
  } else if (own?.unit === "ml" && entry.unit === "unit" && entry.servingGrams) {
    food.options = [food.options[0]!, ...measureOptions("ml")];
  }
  return food;
}

/** Whether naming a weight per unit would let this food be weighed too. */
export const lacksWeight = (food: Loggable) => food.unit === "unit" && !food.unitWeight && !food.baseFoodId;

/** What to change on an entry. The unit goes along only when it is another one, so a plain new amount needs no weight. */
export function entryAmountPatch(entry: Pick<EntryView, "unit" | "servingKey">, log: LoggedAmount): { amount: number; unit?: FoodUnit; servingKey?: string } {
  const otherUnit = log.unit !== entry.unit;
  const otherServing = log.servingKey !== null && (otherUnit || log.servingKey !== entry.servingKey);
  return { amount: log.amount, ...(otherUnit ? { unit: log.unit } : {}), ...(otherServing ? { servingKey: log.servingKey! } : {}) };
}
