import { convertAmount, isCountUnit, localized, perInUnit, storedAmount, tidyAmount, type AmountUnit, type Lang, type Nutrients } from "@panel/core/nutrition";
import type { BaseFoodView } from "@panel/core/nutrition-store";
import type { FoodUnit, UnitKind } from "@panel/db/schema";

// What an amount field offers for a food, and what the typed number means. No React here, so
// the arithmetic the user relies on is covered by tests.

/** One choice of the unit selector. */
export interface AmountOption {
  id: string;
  unit: AmountUnit;
  /** A name of its own ("cup"); null = the translated name of `unit`. */
  label: string | null;
  /** Counted units only: what one weighs in g (or ml), when known. */
  grams: number | null;
  /** The source's serving this is, for foods of the shared database. */
  servingKey: string | null;
}

/** A number as typed, and which option it is in. */
export interface TypedAmount {
  value: string;
  id: string;
}

/** The part of a food that decides how it can be counted. */
export interface Countable {
  unit: FoodUnit;
  unitKind: UnitKind | null;
  unitLabel: string | null;
  unitWeight: number | null;
}

/** The server's limit for one amount. */
export const MAX_AMOUNT = 100_000;

const plain = (unit: AmountUnit): AmountOption => ({ id: unit, unit, label: null, grams: null, servingKey: null });

/** Millilitres stand alone: without a density they are not grams. */
export const measureOptions = (unit: "g" | "ml"): AmountOption[] => (unit === "ml" ? [plain("ml")] : [plain("mg"), plain("g"), plain("kg")]);

/** Slices and servings have translated names; a plain unit may have the user's own ("cup"). */
export const ownLabel = (kind: UnitKind | null, label: string | null) => (kind === "slice" || kind === "serving" ? null : label?.trim() || null);

/** Every way to count the user's own (or a typed) food. The food's own way comes first where it is a unit. */
export function optionsFor(food: Countable): AmountOption[] {
  const kind = food.unitKind ?? "unit";
  const weight = food.unitWeight && food.unitWeight > 0 ? food.unitWeight : null;
  const count: AmountOption = { id: kind, unit: kind, label: ownLabel(food.unitKind, food.unitLabel), grams: weight, servingKey: null };
  if (food.unit === "unit") return weight ? [count, ...measureOptions("g")] : [count];
  return weight ? [...measureOptions(food.unit), count] : measureOptions(food.unit);
}

export const servingId = (key: string) => `s:${key}`;

/** A base food: the source's servings, then weight. */
export function baseOptions(food: Pick<BaseFoodView, "servings">, lang: Lang): AmountOption[] {
  const servings = food.servings
    .filter((serving) => serving.grams > 0)
    .map((serving): AmountOption => ({ id: servingId(serving.key), unit: "serving", label: localized(serving.labelHe, serving.labelEn, lang), grams: serving.grams, servingKey: serving.key }));
  return [...servings, ...measureOptions("g")];
}

/** The chosen option, or the food's natural one when that choice is not offered (any more). */
export function chosenOption(options: readonly AmountOption[], id: string): AmountOption {
  const first = options[0]!;
  return options.find((option) => option.id === id) ?? (isCountUnit(first.unit) ? first : (options.find((option) => option.unit === "g") ?? first));
}

const typedNumber = (value: string) => (value.trim() === "" ? NaN : Number(value));

/** Numbers for an input: no long tails, but small amounts keep their digits. */
function inputText(value: number, unit: AmountUnit): string {
  if (!isCountUnit(unit)) return plainText(value);
  const rounded = Math.round(value * 100) / 100;
  return plainText(rounded > 0 ? rounded : Number(value.toPrecision(2)));
}

/** Never "1e-7", which a number field would show as such. */
const plainText = (value: number) => (Math.abs(value) < 1e-6 && value !== 0 ? value.toFixed(10).replace(/0+$/, "") : String(value));

/**
 * The typed number after choosing another unit: 1.5 kg becomes 1500 g, and 2 slices of 30 g
 * become 60 g. Between two servings (slice, cup), or without a weight, the number stays.
 */
export function switchUnit(value: string, from: AmountOption, to: AmountOption, unitWeight: number | null = null): string {
  const number = typedNumber(value);
  if (!Number.isFinite(number) || from.id === to.id) return value;
  const converted = convertAmount(number, from.unit, to.unit, (isCountUnit(from.unit) ? from.grams : to.grams) ?? unitWeight);
  return converted === null || converted === number ? value : inputText(converted, to.unit);
}

/** How a stored amount is first shown in the field; under a gram it opens in mg. */
export function startAmount(amount: number, unit: FoodUnit, options: readonly AmountOption[], servingKey: string | null = null): TypedAmount {
  if (unit === "unit") {
    const option = options.find((item) => servingKey !== null && item.servingKey === servingKey) ?? options.find((item) => isCountUnit(item.unit));
    return { value: plainText(amount), id: option?.id ?? "unit" };
  }
  if (unit === "g" && amount > 0 && amount < 1) return { value: inputText(convertAmount(amount, "g", "mg")!, "mg"), id: "mg" };
  return { value: plainText(amount), id: unit };
}

/** What a typed amount comes to, ready to send. */
export interface LoggedAmount {
  amount: number;
  unit: FoodUnit;
  unitKind: UnitKind | null;
  unitLabel: string | null;
  servingKey: string | null;
  /** Values per 100 g/ml or per one unit, matching `unit`. */
  per: Nutrients;
  /** Total weight, when known. */
  grams: number | null;
}

/** Null when the number is missing or impossible, or the food cannot be counted that way. */
export function toLog(food: { per: Nutrients; unit: FoodUnit; unitWeight: number | null }, value: string, option: AmountOption): LoggedAmount | null {
  const number = typedNumber(value);
  if (!(number > 0)) return null;
  const stored = storedAmount(number, option.unit);
  if (!(stored.amount > 0) || stored.amount > MAX_AMOUNT) return null;
  const weight = option.grams ?? food.unitWeight;
  const per = perInUnit(food.per, food.unit, weight, stored.unit);
  if (!per) return null;
  // Another serving of something logged by the unit (slice -> cup): its values follow the weight.
  const factor = food.unit === "unit" && stored.unit === "unit" && food.unitWeight && option.grams ? option.grams / food.unitWeight : 1;
  return {
    ...stored,
    unitKind: option.servingKey ? null : stored.unitKind,
    unitLabel: option.servingKey || stored.unit !== "unit" ? null : option.label,
    servingKey: option.servingKey,
    per: factor === 1 ? per : { calories: per.calories * factor, protein: per.protein * factor, carbs: per.carbs * factor, fat: per.fat * factor },
    grams: stored.unit === "unit" ? (weight ? stored.amount * weight : null) : stored.amount,
  };
}

/** The typed amount counted in the food's own unit, as its "usual amount" is stored. */
export function inFoodUnit(value: string, option: AmountOption, unit: FoodUnit, unitWeight: number | null): number | null {
  const number = typedNumber(value);
  if (!(number > 0)) return null;
  const target: AmountUnit = unit === "unit" ? (isCountUnit(option.unit) ? option.unit : "unit") : unit;
  return convertAmount(number, option.unit, target, option.grams ?? unitWeight);
}

type StepFamily = "mg" | "g" | "kg" | "ml" | "count";
const familyOf = (unit: AmountUnit): StepFamily => (isCountUnit(unit) ? "count" : unit);

/** What plus and minus can change the amount by, and which one is chosen at first. */
const STEPS: Record<StepFamily, { steps: readonly number[]; first: number }> = {
  mg: { steps: [10, 50, 100, 250], first: 50 },
  g: { steps: [10, 25, 50, 100], first: 10 },
  kg: { steps: [0.05, 0.1, 0.25, 0.5], first: 0.1 },
  ml: { steps: [10, 25, 50, 100], first: 50 },
  count: { steps: [0.25, 0.5, 1], first: 1 },
};
/** `family` names the remembered choice: grams keep their step when servings have another. */
export const stepsFor = (unit: AmountUnit) => ({ family: familyOf(unit), ...STEPS[familyOf(unit)] });

const QUICK: Record<StepFamily, readonly number[]> = { mg: [100, 250, 500], g: [100, 150, 200], kg: [0.25, 0.5, 1], ml: [100, 200, 250], count: [0.5, 1, 2] };

/** Amounts for one tap in the unit on screen, with the food's usual one among them. */
export function quickFor(option: AmountOption, usual?: TypedAmount): number[] {
  const list = QUICK[familyOf(option.unit)];
  const start = usual?.id === option.id ? Number(usual.value) : NaN;
  return [...new Set(start > 0 ? [start, ...list] : list)].sort((a, b) => a - b);
}

/** One tap on plus or minus. Null when it would leave nothing (0 or less) or pass the limit. */
export function stepAmount(value: string, step: number, direction: 1 | -1): string | null {
  const number = typedNumber(value);
  const next = tidyAmount((number > 0 ? number : 0) + direction * step);
  return next > 0 && next <= MAX_AMOUNT ? plainText(next) : null;
}

/** The first amount of something new: 100 g or ml, or one unit. */
export const usualFor = (food: Pick<Countable, "unit" | "unitKind">): TypedAmount => (food.unit === "unit" ? { value: "1", id: food.unitKind ?? "unit" } : { value: "100", id: food.unit });

/** An amount after the food's units changed: kept while it can still be counted that way (a slice may become a serving). */
export function keepAmount(amount: TypedAmount | null, options: readonly AmountOption[], food: Pick<Countable, "unit" | "unitKind">): TypedAmount {
  if (amount && options.some((option) => option.id === amount.id)) return amount;
  const count = options.find((option) => isCountUnit(option.unit));
  return amount && count && isCountUnit(amount.id as AmountUnit) ? { value: amount.value, id: count.id } : usualFor(food);
}

/** A food's values as they stand in the form, and what they are for. */
export interface Basis {
  unit: FoodUnit;
  per: Nutrients | null;
  unitWeight: number | null;
}

/**
 * The values after switching between "per 100" and "per unit". Going straight back gives the very numbers it
 * came from (`before`), so a look at the other side never changes a saved food. Null = nothing typed yet.
 */
export function switchBasis(now: Basis, to: FoodUnit, before: Basis | null): Nutrients | null | "needs_weight" {
  // Between 100 g and 100 ml the numbers stay: without a density there is nothing to convert by.
  if (!now.per || now.unit === to || (now.unit !== "unit" && to !== "unit")) return now.per;
  if (!now.unitWeight) return "needs_weight";
  if (before?.per && before.unit === to && before.unitWeight === now.unitWeight) return before.per;
  return perInUnit(now.per, now.unit, now.unitWeight, to);
}

/** A stored amount for reading: under a gram in mg, and never rounded down to zero. */
export function shownAmount(amount: number, unit: FoodUnit): { value: string; unit: FoodUnit | "mg" } {
  if (unit === "g" && amount > 0 && amount < 1) return { value: short(amount * 1000), unit: "mg" };
  return { value: short(amount), unit };
}

function short(value: number): string {
  if (value >= 10) return String(Number(value.toFixed(1)));
  if (value >= 1 || value <= 0) return String(Number(value.toFixed(2)));
  return plainText(Number(value.toPrecision(2)));
}
