import type { FoodUnit, LogMode, MealSlot, UnitKind } from "@panel/db/schema";

// Pure nutrition helpers shared by the store, the API and the screens.

export const MEALS: readonly MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];
export const FOOD_UNITS: readonly FoodUnit[] = ["g", "ml", "unit"];
export const LOG_MODES: readonly LogMode[] = ["serving", "weight"];

export interface Nutrients {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export const ZERO: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };

/** Grams and ml are counted per 100; units per one. */
export const basisOf = (unit: FoodUnit) => (unit === "unit" ? 1 : 100);

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Exact totals for `amount` of a food whose values are per 100 g/ml or per unit. Stored
 * unrounded, so editing an amount later scales from the true values, not rounded ones.
 */
export function scaleExact(per: Nutrients, unit: FoodUnit, amount: number): Nutrients {
  const factor = amount / basisOf(unit);
  return { calories: per.calories * factor, protein: per.protein * factor, carbs: per.carbs * factor, fat: per.fat * factor };
}

/** Totals for `amount`, rounded for display. */
export function scaleNutrients(per: Nutrients, unit: FoodUnit, amount: number): Nutrients {
  const factor = amount / basisOf(unit);
  return {
    calories: Math.round(per.calories * factor),
    protein: round1(per.protein * factor),
    carbs: round1(per.carbs * factor),
    fat: round1(per.fat * factor),
  };
}

/** Values per 100 g/ml or per unit, back from a logged (unrounded) total. */
export function perBasis(total: Nutrients, unit: FoodUnit, amount: number): Nutrients {
  if (amount <= 0) return { ...ZERO };
  const factor = basisOf(unit) / amount;
  return { calories: total.calories * factor, protein: total.protein * factor, carbs: total.carbs * factor, fat: total.fat * factor };
}

export function sumNutrients(items: readonly Nutrients[]): Nutrients {
  const total = items.reduce(
    (sum, item) => ({ calories: sum.calories + item.calories, protein: sum.protein + item.protein, carbs: sum.carbs + item.carbs, fat: sum.fat + item.fat }),
    { ...ZERO },
  );
  return { calories: Math.round(total.calories), protein: round1(total.protein), carbs: round1(total.carbs), fat: round1(total.fat) };
}

/** Share of the calories from protein, carbs and fat (4, 4 and 9 kcal per gram), in whole percent. */
export function macroSplit(n: Pick<Nutrients, "protein" | "carbs" | "fat">): { protein: number; carbs: number; fat: number } | null {
  const p = n.protein * 4;
  const c = n.carbs * 4;
  const f = n.fat * 9;
  const total = p + c + f;
  if (total <= 0) return null;
  const protein = Math.round((p / total) * 100);
  const carbs = Math.round((c / total) * 100);
  return { protein, carbs, fat: Math.max(0, 100 - protein - carbs) };
}

// --- Saved meals and recipes ----------------------------------------------------

/** One ingredient: its totals, and its weight when known. */
export interface MealPart extends Nutrients {
  grams: number | null;
}

/** A meal or recipe seen as one food. Nothing here is rounded. */
export interface MealFacts {
  totals: Nutrients;
  perPortion: Nutrients;
  /** Null when the weight is not known. */
  per100: Nutrients | null;
  /** The final weight when given, else the ingredients' sum; null when some ingredient has no weight. */
  totalGrams: number | null;
  portionGrams: number | null;
  /** No final weight was given: the weight is the sum of the ingredients. */
  weightFromParts: boolean;
  /** Ingredients whose weight is not known. */
  partsWithoutWeight: number;
}

export function mealFacts(parts: readonly MealPart[], portions: number, finalWeight: number | null = null): MealFacts {
  const totals = parts.reduce<Nutrients>((sum, part) => ({ calories: sum.calories + part.calories, protein: sum.protein + part.protein, carbs: sum.carbs + part.carbs, fat: sum.fat + part.fat }), { ...ZERO });
  const count = portions > 0 ? portions : 1;
  const partsWithoutWeight = parts.filter((part) => part.grams === null).length;
  const given = finalWeight !== null && finalWeight > 0 ? finalWeight : null;
  const summed = parts.length > 0 && partsWithoutWeight === 0 ? parts.reduce((sum, part) => sum + part.grams!, 0) : 0;
  const totalGrams = given ?? (summed > 0 ? summed : null);
  return {
    totals,
    perPortion: scaleExact(totals, "unit", 1 / count),
    per100: totalGrams === null ? null : perBasis(totals, "g", totalGrams),
    totalGrams,
    portionGrams: totalGrams === null ? null : totalGrams / count,
    weightFromParts: given === null,
    partsWithoutWeight,
  };
}

/** 100 g of anything holds at most 100 g of macros and little more than pure fat's 900 kcal. */
export const plausibleWeighed = (per: Nutrients) => per.calories <= 950 && per.protein + per.carbs + per.fat <= 100.5;

/** The meal closest to an hour of the day: the first choice wherever one has to be picked. */
export function mealForHour(hour: number): MealSlot {
  if (hour >= 4 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 18 && hour < 23) return "dinner";
  return "snack";
}

// --- Serving or weight --------------------------------------------------------

export type Lang = "he" | "en";

/** A named serving of a base food and what it weighs. */
export interface Serving {
  key: string;
  labelHe: string;
  labelEn: string;
  grams: number;
}

/** What logging needs from a base food: values per 100 g and its servings. */
export interface ServingFood {
  per100: Nutrients;
  servings: readonly Serving[];
}

/** The name in the app's language, or the other one when that is missing. */
export function localized(he: string | null | undefined, en: string | null | undefined, lang: Lang): string {
  const first = lang === "en" ? en : he;
  const second = lang === "en" ? he : en;
  return first?.trim() ? first : (second ?? "");
}

/** A food with servings opens on its first serving; one without is logged by weight. */
export function defaultLogMode(food: Pick<ServingFood, "servings">): LogMode {
  return food.servings.length > 0 ? "serving" : "weight";
}

/** The mode an entry was logged in; rows from before modes existed follow their unit. */
export function modeOfUnit(unit: FoodUnit): LogMode {
  return unit === "unit" ? "serving" : "weight";
}

/** Whether a stored unit fits a mode: servings are counted as units, weight in grams or ml. */
export function unitFitsMode(unit: FoodUnit, mode: LogMode): boolean {
  return mode === "serving" ? unit === "unit" : unit !== "unit";
}

/** How an entry of a base food is stored: the same shape as every other entry. */
export interface BaseFoodLog {
  mode: LogMode;
  unit: FoodUnit;
  /** Servings, or grams. */
  amount: number;
  /** Values per one serving (serving mode) or per 100 g (weight mode). */
  per: Nutrients;
  serving: Serving | null;
  /** Total weight eaten. */
  grams: number;
}

/**
 * Turns "2 slices" or "60 g" of a base food into an entry. A serving is stored as a unit
 * whose values are the 100 g values scaled to its weight, so "2 × slice (30 g)" and
 * "60 g" add up to exactly the same totals. Null when the serving is not the food's.
 */
export function baseFoodLog(food: ServingFood, mode: LogMode, quantity: number, servingKey?: string | null): BaseFoodLog | null {
  if (!(quantity > 0)) return null;
  if (mode === "weight") return { mode, unit: "g", amount: quantity, per: { ...food.per100 }, serving: null, grams: quantity };
  const serving = food.servings.find((item) => item.key === servingKey);
  if (!serving || !(serving.grams > 0)) return null;
  return { mode, unit: "unit", amount: quantity, per: scaleExact(food.per100, "g", serving.grams), serving, grams: quantity * serving.grams };
}

/** Best match of either name, so a food is found in Hebrew or English whatever the UI language. */
export function bilingualMatchScore(nameHe: string, nameEn: string, query: string): number {
  return Math.max(matchScore(nameHe, query), matchScore(nameEn, query));
}

/** Folds case, Hebrew points and punctuation so "קוטג'" finds "קוטג" and "Cottage" finds "cottage". */
export function normalizeFoodName(value: string): string {
  return value
    // The maqaf (־) joins words like a hyphen; it must separate them, not vanish with the points.
    .replace(/־/g, " ")
    .normalize("NFKD")
    .replace(/[֑-ׇ̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** 0 = no match; higher is better: whole name, start of name, start of a word, anywhere. */
export function matchScore(name: string, query: string): number {
  const n = normalizeFoodName(name);
  const q = normalizeFoodName(query);
  if (!q) return 1;
  if (n === q) return 4;
  if (n.startsWith(q)) return 3;
  if (n.split(" ").some((word) => word.startsWith(q))) return 2;
  return n.includes(q) ? 1 : 0;
}

// --- Days -------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The `count` days ending with `last`, oldest first. */
export function dayRange(last: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addDays(last, index - count + 1));
}

// --- Statistics -------------------------------------------------------------

export interface Goals {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export interface DayTotal extends Nutrients {
  day: string;
  entries: number;
}

export interface NutritionStats {
  days: DayTotal[];
  /** Days with at least one entry. */
  loggedDays: number;
  /** Averages over logged days only (an unlogged day is unknown, not a fast), today left out while it is still going. */
  average: Nutrients | null;
  split: { protein: number; carbs: number; fat: number } | null;
  /** How many days the averages are over. */
  averagedDays: number;
  /** Finished logged days within 10% of the calorie goal. */
  onGoalDays: number | null;
  /** Logged days in a row, ending today or yesterday. */
  streak: number;
}

/** Day totals for every day of the range (empty days as zero) and the summary numbers. */
export function buildStats(totals: readonly DayTotal[], last: string, count: number, goals: Goals | null, inProgress?: string): NutritionStats {
  const byDay = new Map(totals.map((total) => [total.day, total]));
  const days = dayRange(last, count).map((day) => byDay.get(day) ?? { day, entries: 0, ...ZERO });
  const logged = days.filter((day) => day.entries > 0);
  // Half a day would pull every average down; it counts once it is the only day there is.
  const complete = logged.filter((day) => day.day !== inProgress);
  const counted = complete.length > 0 ? complete : logged;
  const sum = sumNutrients(counted);
  const average =
    counted.length > 0
      ? {
          calories: Math.round(sum.calories / counted.length),
          protein: round1(sum.protein / counted.length),
          carbs: round1(sum.carbs / counted.length),
          fat: round1(sum.fat / counted.length),
        }
      : null;
  const goal = goals?.calories ?? null;
  const onGoalDays = goal ? complete.filter((day) => Math.abs(day.calories - goal) <= goal * 0.1).length : null;

  let streak = 0;
  let index = days.length - 1;
  // Today may simply not be logged yet: then the streak counts from yesterday.
  if (index >= 0 && days[index]!.entries === 0) index -= 1;
  while (index >= 0 && days[index]!.entries > 0) {
    streak += 1;
    index -= 1;
  }
  return { days, loggedDays: logged.length, averagedDays: counted.length, average, split: average ? macroSplit(average) : null, onGoalDays, streak };
}

/**
 * Days folded into weeks of seven counted back from the last day, so the newest week is
 * whole (the oldest may be short). Each bar is the week's average logged day; a day still
 * going is left out unless it is the only one.
 */
export function weeklyTotals(days: readonly DayTotal[], inProgress?: string): DayTotal[] {
  const weeks: DayTotal[] = [];
  for (let end = days.length; end > 0; end -= 7) {
    const chunk = days.slice(Math.max(0, end - 7), end);
    const loggedAll = chunk.filter((day) => day.entries > 0);
    const finished = loggedAll.filter((day) => day.day !== inProgress);
    const logged = finished.length > 0 ? finished : loggedAll;
    // A week's bar is its average logged day, comparable with the daily goal.
    const sum = sumNutrients(logged);
    const n = Math.max(1, logged.length);
    weeks.push({
      day: chunk[0]!.day,
      entries: loggedAll.reduce((total, day) => total + day.entries, 0),
      calories: Math.round(sum.calories / n),
      protein: round1(sum.protein / n),
      carbs: round1(sum.carbs / n),
      fat: round1(sum.fat / n),
    });
  }
  return weeks.reverse();
}

/** Logged days in a row ending today, or yesterday when today has nothing yet. `days` is any set of logged days. */
export function streakFrom(loggedDays: ReadonlySet<string>, today: string): number {
  let day = loggedDays.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (loggedDays.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

// --- Search -------------------------------------------------------------------

/**
 * One spelling for searching: like normalizeFoodName, but apostrophes and quotes vanish instead of
 * splitting the word (צ'דר = צדר, קוטג' = קוטג), and doubled yod/vav count once (עגבנייה = עגבניה).
 * Used for the stored search columns and for the query, so both must go through here.
 */
export function foldForSearch(value: string): string {
  return normalizeFoodName(value.replace(/['"`´‘’“”׳״]/g, ""))
    .replace(/י{2,}/g, "י")
    .replace(/ו{2,}/g, "ו");
}

export const MAX_SEARCH_WORDS = 8;

/** The words of a query, folded; every one must be found, in any order. */
export function searchWords(query: string): string[] {
  return [...new Set(foldForSearch(query).split(" ").filter(Boolean))].slice(0, MAX_SEARCH_WORDS);
}

/** Digits of a barcode, or null when it cannot be one (EAN-8, UPC-A, EAN-13, GTIN-14). */
export function cleanBarcode(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{8,14}$/.test(digits)) return null;
  // UPC-A is EAN-13 with a leading zero, which is how Open Food Facts stores it.
  return digits.length === 12 ? `0${digits}` : digits;
}

/**
 * Codes a shop prints itself (scale labels, deli counters) start with 2 and mean something else in
 * every shop, so only the user's own food may answer to one.
 */
export const isInStoreBarcode = (barcode: string) => barcode.length === 13 && barcode.startsWith("2");

// --- Amount units ---------------------------------------------------------------

/** What an amount can be typed in. Stored amounts stay g, ml or units. */
export type AmountUnit = "mg" | "g" | "kg" | "ml" | "unit" | "slice" | "serving";
export const WEIGHT_UNITS: readonly AmountUnit[] = ["mg", "g", "kg"];
export const UNIT_KINDS: readonly UnitKind[] = ["unit", "slice", "serving"];

const GRAMS: Partial<Record<AmountUnit, number>> = { mg: 0.001, g: 1, kg: 1000, ml: 1 };

export const isCountUnit = (unit: AmountUnit): unit is UnitKind => unit === "unit" || unit === "slice" || unit === "serving";

/** Drops floating point dust (0.1 + 0.2) without losing milligrams. */
export const tidyAmount = (value: number) => Number(value.toPrecision(10));

/**
 * The same amount in another unit: 1.5 kg = 1500 g; with a weight per unit, 2 slices of 30 g = 60 g.
 * Null when it cannot be known (units without a weight); the typed number then stays as it is.
 */
export function convertAmount(value: number, from: AmountUnit, to: AmountUnit, gramsPerUnit?: number | null): number | null {
  if (from === to || (isCountUnit(from) && isCountUnit(to))) return value;
  const perUnit = gramsPerUnit && gramsPerUnit > 0 ? gramsPerUnit : undefined;
  const fromGrams = GRAMS[from] ?? perUnit;
  const toGrams = GRAMS[to] ?? perUnit;
  if (fromGrams === undefined || toGrams === undefined) return null;
  return tidyAmount((value * fromGrams) / toGrams);
}

/** How a typed amount is stored: mg and kg as g, slices and servings as units. */
export function storedAmount(value: number, unit: AmountUnit): { amount: number; unit: FoodUnit; unitKind: UnitKind | null } {
  if (isCountUnit(unit)) return { amount: value, unit: "unit", unitKind: unit };
  if (unit === "ml") return { amount: value, unit: "ml", unitKind: null };
  return { amount: convertAmount(value, unit, "g")!, unit: "g", unitKind: null };
}

/**
 * A food's values for another way of counting it: per 100 g from per unit and back.
 * Null when the units differ and the food has no weight per unit.
 */
export function perInUnit(per: Nutrients, foodUnit: FoodUnit, unitWeight: number | null | undefined, wanted: FoodUnit): Nutrients | null {
  if (foodUnit === wanted) return { calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat };
  if (!unitWeight || unitWeight <= 0) return null;
  // g and ml of the same food are not interchangeable without a density.
  if (foodUnit !== "unit" && wanted !== "unit") return null;
  return wanted === "unit" ? scaleExact(per, foodUnit, unitWeight) : perBasis(per, wanted, unitWeight);
}
