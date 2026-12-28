import { schema, type Database } from "@panel/db";
import type { BaseFoodCategory, BaseFoodSource, FoodUnit, LogMode, MealSlot, UnitKind } from "@panel/db/schema";
import { and, asc, desc, eq, gte, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import {
  addDays,
  buildStats,
  modeOfUnit,
  perBasis,
  scaleExact,
  streakFrom,
  sumNutrients,
  type DayTotal,
  type Goals,
  type Nutrients,
  type NutritionStats,
  type Serving,
} from "./nutrition";

const { nutritionBaseFoods, nutritionBaseFoodServings, nutritionEntries, nutritionFavorites, nutritionFoods, nutritionGoals } = schema;

/** A name in both languages; screens show the one the app is in. */
export interface Bilingual {
  he: string;
  en: string;
}

export interface EntryView extends Nutrients {
  id: string;
  day: string;
  meal: MealSlot;
  eatenAt: string;
  foodId: string | null;
  builtinKey: string | null;
  name: string;
  emoji: string | null;
  amount: number;
  unit: FoodUnit;
  unitLabel: string | null;
  /** Serving or weight (added in v2.x; older clients ignore it). */
  logMode: LogMode;
  baseFoodId: string | null;
  servingKey: string | null;
  /** Grams in one serving, for serving entries of a base food. */
  servingGrams: number | null;
  /** For base foods: the name and serving label in both languages, so they follow the app's language. */
  names: Bilingual | null;
  unitLabels: Bilingual | null;
  /** What one unit was (own foods, saved meals): shown in the app's language. */
  unitKind: UnitKind | null;
  savedMealId: string | null;
}

/** A food of the shared database, values per 100 g. */
export interface BaseFoodView {
  id: string;
  slug: string;
  category: BaseFoodCategory;
  nameHe: string;
  nameEn: string;
  emoji: string | null;
  per100: Nutrients;
  servings: Serving[];
  sourceUrl: string;
  /** "moh" = Ministry of Health, "off" = Open Food Facts (needs its attribution shown). */
  source: BaseFoodSource;
  brand: string | null;
  barcode: string | null;
  /** Which names were translated by us rather than given by the source. */
  autoTranslated: { he: boolean; en: boolean };
  /** A macro is missing in the source and counted as 0. */
  incomplete: boolean;
}

export interface FoodView extends Nutrients {
  id: string;
  name: string;
  emoji: string | null;
  unit: FoodUnit;
  unitLabel: string | null;
  serving: number;
  favorite: boolean;
  /** The name in the other language (optional). */
  altName: string | null;
  barcode: string | null;
  /** What one unit is called; null = plain unit, named by unitLabel. */
  unitKind: UnitKind | null;
  /** Grams (or ml) in one unit, optional. */
  unitWeight: number | null;
}

/** Something eaten lately, ready to log again with the same values (per 100 g/ml or per unit). */
export interface RecentFood extends Nutrients {
  name: string;
  emoji: string | null;
  unit: FoodUnit;
  unitLabel: string | null;
  foodId: string | null;
  builtinKey: string | null;
  /** The amount logged last time. */
  lastAmount: number;
  count: number;
  baseFoodId: string | null;
  logMode: LogMode;
  servingKey: string | null;
  names: Bilingual | null;
  unitLabels: Bilingual | null;
  unitKind: UnitKind | null;
  savedMealId: string | null;
  /** The whole base food it came from, so it can be logged again without another request. */
  base: BaseFoodView | null;
}

export interface NutritionDay {
  day: string;
  /** Today on the server (Asia/Jerusalem), so a page left open overnight notices the new day. */
  today: string;
  entries: EntryView[];
  totals: Nutrients;
  goals: Goals | null;
  foods: FoodView[];
  recent: RecentFood[];
  /** Starred foods of the shared database (own foods carry `favorite` themselves). */
  favorites: BaseFoodView[];
}

type EntryRow = typeof nutritionEntries.$inferSelect;

/** Names of the base foods (and their servings) the rows came from, in both languages. */
async function baseFoodNames(db: Database, rows: readonly EntryRow[]) {
  const ids = [...new Set(rows.map((row) => row.baseFoodId).filter((id): id is string => id !== null))];
  const names = new Map<string, Bilingual>();
  const labels = new Map<string, Bilingual>();
  if (ids.length === 0) return { names, labels };
  const [foods, servings] = await Promise.all([
    db.select({ id: nutritionBaseFoods.id, he: nutritionBaseFoods.nameHe, en: nutritionBaseFoods.nameEn }).from(nutritionBaseFoods).where(inArray(nutritionBaseFoods.id, ids)),
    db
      .select({ foodId: nutritionBaseFoodServings.foodId, key: nutritionBaseFoodServings.key, he: nutritionBaseFoodServings.labelHe, en: nutritionBaseFoodServings.labelEn })
      .from(nutritionBaseFoodServings)
      .where(inArray(nutritionBaseFoodServings.foodId, ids)),
  ]);
  for (const food of foods) names.set(food.id, { he: food.he, en: food.en });
  for (const serving of servings) labels.set(`${serving.foodId}|${serving.key}`, { he: serving.he, en: serving.en });
  return { names, labels };
}

type Names = Awaited<ReturnType<typeof baseFoodNames>>;

function localizedOf(row: EntryRow, lookup: Names) {
  const names = (row.baseFoodId && lookup.names.get(row.baseFoodId)) || null;
  const unitLabels = (row.baseFoodId && row.servingKey && lookup.labels.get(`${row.baseFoodId}|${row.servingKey}`)) || null;
  return { names, unitLabels };
}

const toEntry = (row: EntryRow, lookup: Names): EntryView => ({
  id: row.id,
  day: row.day,
  meal: row.meal,
  eatenAt: row.eatenAt.toISOString(),
  foodId: row.foodId,
  builtinKey: row.builtinKey,
  name: row.name,
  emoji: row.emoji,
  amount: row.amount,
  unit: row.unit,
  unitLabel: row.unitLabel,
  calories: row.calories,
  protein: row.protein,
  carbs: row.carbs,
  fat: row.fat,
  logMode: row.logMode ?? modeOfUnit(row.unit),
  baseFoodId: row.baseFoodId,
  servingKey: row.servingKey,
  servingGrams: row.servingGrams,
  unitKind: row.unitKind,
  savedMealId: row.savedMealId,
  ...localizedOf(row, lookup),
});

export const toFood = (row: typeof nutritionFoods.$inferSelect): FoodView => ({
  id: row.id,
  name: row.name,
  emoji: row.emoji,
  unit: row.unit,
  unitLabel: row.unitLabel,
  serving: row.serving,
  favorite: row.favorite,
  calories: row.calories,
  protein: row.protein,
  carbs: row.carbs,
  fat: row.fat,
  altName: row.altName,
  barcode: row.barcode,
  unitKind: row.unitKind,
  unitWeight: row.unitWeight,
});

export async function getGoals(db: Database, userId: string): Promise<Goals | null> {
  const [row] = await db.select().from(nutritionGoals).where(eq(nutritionGoals.userId, userId));
  return row ? { calories: row.calories, protein: row.protein, carbs: row.carbs, fat: row.fat } : null;
}

export async function setGoals(db: Database, userId: string, goals: Goals): Promise<void> {
  await db
    .insert(nutritionGoals)
    .values({ userId, ...goals, updatedAt: new Date() })
    .onConflictDoUpdate({ target: nutritionGoals.userId, set: { ...goals, updatedAt: new Date() } });
}

export async function listFoods(db: Database, userId: string): Promise<FoodView[]> {
  const rows = await db.select().from(nutritionFoods).where(eq(nutritionFoods.userId, userId)).orderBy(desc(nutritionFoods.favorite), asc(nutritionFoods.name));
  return rows.map(toFood);
}

const RECENT_DAYS = 60;
const RECENT_LIMIT = 16;

/** What was eaten in the last two months, most often first, one row per food. */
export async function recentFoods(db: Database, userId: string): Promise<RecentFood[]> {
  const rows = await db
    .select()
    .from(nutritionEntries)
    .where(and(eq(nutritionEntries.userId, userId), gte(nutritionEntries.eatenAt, sql`now() - make_interval(days => ${RECENT_DAYS})`)))
    .orderBy(desc(nutritionEntries.eatenAt))
    .limit(500);
  const lookup = await baseFoodNames(db, rows);
  const byKey = new Map<string, RecentFood & { last: number }>();
  for (const row of rows) {
    const key = row.foodId
      ? `f:${row.foodId}`
      : row.baseFoodId
        ? `s:${row.baseFoodId}`
        : row.builtinKey
          ? `b:${row.builtinKey}`
          : row.savedMealId ? `m:${row.savedMealId}` : `n:${row.name.toLowerCase()}|${row.unit}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }
    byKey.set(key, {
      ...perBasis(row, row.unit, row.amount),
      name: row.name,
      emoji: row.emoji,
      unit: row.unit,
      unitLabel: row.unitLabel,
      foodId: row.foodId,
      builtinKey: row.builtinKey,
      lastAmount: row.amount,
      count: 1,
      baseFoodId: row.baseFoodId,
      logMode: row.logMode ?? modeOfUnit(row.unit),
      servingKey: row.servingKey,
      unitKind: row.unitKind,
      savedMealId: row.savedMealId,
      base: null,
      ...localizedOf(row, lookup),
      last: row.eatenAt.getTime(),
    });
  }
  const top = [...byKey.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, RECENT_LIMIT)
    .map(({ last: _last, ...food }) => {
      void _last;
      return food;
    });
  const bases = new Map((await getBaseFoods(db, top.flatMap((food) => (food.baseFoodId ? [food.baseFoodId] : [])))).map((food) => [food.id, food]));
  return top.map((food) => ({ ...food, base: (food.baseFoodId && bases.get(food.baseFoodId)) || null }));
}

/** Base foods the user starred, by name. */
export async function listFavorites(db: Database, userId: string): Promise<BaseFoodView[]> {
  const rows = await db.select({ id: nutritionFavorites.baseFoodId }).from(nutritionFavorites).where(eq(nutritionFavorites.userId, userId)).orderBy(desc(nutritionFavorites.createdAt)).limit(200);
  return getBaseFoods(db, rows.map((row) => row.id));
}

/** Stars or unstars a base food. False when there is no such food. */
export async function setFavorite(db: Database, userId: string, baseFoodId: string, on: boolean): Promise<boolean> {
  if (!on) {
    await db.delete(nutritionFavorites).where(and(eq(nutritionFavorites.userId, userId), eq(nutritionFavorites.baseFoodId, baseFoodId)));
    return true;
  }
  const [food] = await db.select({ id: nutritionBaseFoods.id }).from(nutritionBaseFoods).where(eq(nutritionBaseFoods.id, baseFoodId));
  if (!food) return false;
  await db.insert(nutritionFavorites).values({ userId, baseFoodId }).onConflictDoNothing();
  return true;
}

export async function getNutritionDay(db: Database, userId: string, day: string, today: string): Promise<NutritionDay> {
  const [rows, goals, foods, recent, favorites] = await Promise.all([
    db
      .select()
      .from(nutritionEntries)
      .where(and(eq(nutritionEntries.userId, userId), eq(nutritionEntries.day, day)))
      .orderBy(asc(nutritionEntries.eatenAt), asc(nutritionEntries.createdAt)),
    getGoals(db, userId),
    listFoods(db, userId),
    recentFoods(db, userId),
    listFavorites(db, userId),
  ]);
  const lookup = await baseFoodNames(db, rows);
  const entries = rows.map((row) => toEntry(row, lookup));
  return { day, today, entries, totals: sumNutrients(entries), goals, foods, recent, favorites };
}

export interface NewEntry {
  day: string;
  meal: MealSlot;
  eatenAt?: Date;
  name: string;
  emoji: string | null;
  amount: number;
  unit: FoodUnit;
  unitLabel: string | null;
  /** Values per 100 g/ml or per unit; the entry stores totals for `amount`. */
  per: Nutrients;
  foodId?: string | null;
  builtinKey?: string | null;
  /** Defaults from the unit (units = serving, g/ml = weight). */
  logMode?: LogMode;
  baseFoodId?: string | null;
  servingKey?: string | null;
  servingGrams?: number | null;
  unitKind?: UnitKind | null;
  savedMealId?: string | null;
}

export async function addEntry(db: Database, userId: string, entry: NewEntry): Promise<string> {
  const totals = scaleExact(entry.per, entry.unit, entry.amount);
  const [row] = await db
    .insert(nutritionEntries)
    .values({
      userId,
      day: entry.day,
      meal: entry.meal,
      eatenAt: entry.eatenAt ?? new Date(),
      foodId: entry.foodId ?? null,
      builtinKey: entry.builtinKey ?? null,
      name: entry.name,
      emoji: entry.emoji,
      amount: entry.amount,
      unit: entry.unit,
      unitLabel: entry.unitLabel,
      ...totals,
      logMode: entry.logMode ?? modeOfUnit(entry.unit),
      baseFoodId: entry.baseFoodId ?? null,
      servingKey: entry.servingKey ?? null,
      servingGrams: entry.servingGrams ?? null,
      unitKind: entry.unitKind ?? null,
      savedMealId: entry.savedMealId ?? null,
    })
    .returning({ id: nutritionEntries.id });
  return row!.id;
}

/** How a portion of a saved meal is stored; `unitLabel` is for apps that do not know `unitKind`. */
export const MEAL_PORTION = { unitKind: "serving", unitLabel: "מנה" } as const;

export interface EntryPatch {
  amount?: number;
  meal?: MealSlot;
  day?: string;
  /** Counts it another way (units to grams or back); needs the weight of one unit. */
  unit?: FoodUnit;
  /** For entries of a base food: which serving the units are. */
  servingKey?: string;
}

/**
 * Changes the amount (totals follow in proportion), how it is counted, the meal or the day.
 * The values always come from the entry itself, never from the food, which may have changed since.
 */
export async function updateEntry(db: Database, userId: string, id: string, patch: EntryPatch): Promise<"ok" | "not_found" | "unit_mismatch"> {
  const [row] = await db
    .select()
    .from(nutritionEntries)
    .where(and(eq(nutritionEntries.id, id), eq(nutritionEntries.userId, userId)));
  if (!row) return "not_found";
  const set: Partial<typeof nutritionEntries.$inferInsert> = {};
  if (patch.meal) set.meal = patch.meal;
  if (patch.day) set.day = patch.day;

  const unit = patch.unit ?? row.unit;
  const amount = patch.amount ?? row.amount;
  if (unit === "ml" ? row.unit === "g" : unit === "g" && row.unit === "ml") return "unit_mismatch";
  let oneUnit = row.servingGrams;
  if (patch.servingKey && unit === "unit" && row.baseFoodId) {
    const [serving] = await db
      .select()
      .from(nutritionBaseFoodServings)
      .where(and(eq(nutritionBaseFoodServings.foodId, row.baseFoodId), eq(nutritionBaseFoodServings.key, patch.servingKey)));
    if (!serving) return "unit_mismatch";
    oneUnit = serving.grams;
    Object.assign(set, { servingKey: serving.key, servingGrams: serving.grams, unitLabel: serving.labelHe });
  }
  const changesUnit = unit !== row.unit || (unit === "unit" && oneUnit !== row.servingGrams);
  if (changesUnit) {
    const before = row.unit === "unit" ? row.servingGrams : 1;
    const after = unit === "unit" ? oneUnit : 1;
    if (!before || !after) return "unit_mismatch";
    // Without a new amount the same food is meant: 2 slices of 30 g become 60 g.
    const next = patch.amount ?? (row.amount * before) / after;
    const factor = (next * after) / (row.amount * before);
    if (unit === "unit" && !set.servingKey && row.foodId) {
      // The unit's name comes from the food it was logged from.
      const [food] = await db.select({ unitKind: nutritionFoods.unitKind, unitLabel: nutritionFoods.unitLabel }).from(nutritionFoods).where(eq(nutritionFoods.id, row.foodId));
      if (food) Object.assign(set, food);
    } else if (unit === "unit" && row.savedMealId) Object.assign(set, MEAL_PORTION);
    Object.assign(set, { amount: next, unit, logMode: modeOfUnit(unit), calories: row.calories * factor, protein: row.protein * factor, carbs: row.carbs * factor, fat: row.fat * factor });
  } else if (amount !== row.amount) {
    Object.assign(set, { amount, ...scaleExact(perBasis(row, row.unit, row.amount), row.unit, amount) });
  }
  if (Object.keys(set).length > 0) await db.update(nutritionEntries).set(set).where(eq(nutritionEntries.id, id));
  return "ok";
}

export async function deleteEntry(db: Database, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(nutritionEntries)
    .where(and(eq(nutritionEntries.id, id), eq(nutritionEntries.userId, userId)))
    .returning({ id: nutritionEntries.id });
  return deleted.length > 0;
}

export interface FoodInput extends Nutrients {
  name: string;
  emoji: string | null;
  unit: FoodUnit;
  unitLabel: string | null;
  serving: number;
  favorite?: boolean;
  altName?: string | null;
  barcode?: string | null;
  unitKind?: UnitKind | null;
  unitWeight?: number | null;
}

export async function createFood(db: Database, userId: string, food: FoodInput): Promise<string> {
  const [row] = await db
    .insert(nutritionFoods)
    .values({ userId, ...food, unitLabel: food.unit === "unit" ? food.unitLabel : null })
    .returning({ id: nutritionFoods.id });
  return row!.id;
}

export async function updateFood(db: Database, userId: string, id: string, food: Partial<FoodInput>): Promise<boolean> {
  const updated = await db
    .update(nutritionFoods)
    .set(food)
    .where(and(eq(nutritionFoods.id, id), eq(nutritionFoods.userId, userId)))
    .returning({ id: nutritionFoods.id });
  return updated.length > 0;
}

/** A copy to change freely. The barcode stays with the original, so a scan has one answer. */
export async function duplicateFood(db: Database, userId: string, id: string, name?: string): Promise<string | null> {
  const [food] = await db
    .select()
    .from(nutritionFoods)
    .where(and(eq(nutritionFoods.id, id), eq(nutritionFoods.userId, userId)));
  if (!food) return null;
  const { id: _id, createdAt: _createdAt, ...values } = food;
  void _id;
  void _createdAt;
  const [copy] = await db
    .insert(nutritionFoods)
    .values({ ...values, name: name ?? food.name, favorite: false, barcode: null })
    .returning({ id: nutritionFoods.id });
  return copy!.id;
}

export async function deleteFood(db: Database, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(nutritionFoods)
    .where(and(eq(nutritionFoods.id, id), eq(nutritionFoods.userId, userId)))
    .returning({ id: nutritionFoods.id });
  return deleted.length > 0;
}

export async function ownsFood(db: Database, userId: string, id: string): Promise<FoodView | null> {
  const [row] = await db
    .select()
    .from(nutritionFoods)
    .where(and(eq(nutritionFoods.id, id), eq(nutritionFoods.userId, userId)));
  return row ? toFood(row) : null;
}

export interface TopFood {
  name: string;
  emoji: string | null;
  count: number;
  calories: number;
}

export interface NutritionReport extends NutritionStats {
  goals: Goals | null;
  topFoods: TopFood[];
  /** Average calories from each meal per day, over the same days as the averages. */
  meals: Record<MealSlot, number>;
}

/** Statistics for the `count` days ending with `last`. */
export async function getNutritionReport(db: Database, userId: string, last: string, count: number): Promise<NutritionReport> {
  const first = addDays(last, 1 - count);
  const inRange = and(eq(nutritionEntries.userId, userId), gte(nutritionEntries.day, first), lte(nutritionEntries.day, last));
  const [dayRows, foodRows, mealRows, goals] = await Promise.all([
    db
      .select({
        day: nutritionEntries.day,
        entries: sql<number>`count(*)::int`,
        calories: sql<number>`coalesce(sum(${nutritionEntries.calories}), 0)::float`,
        protein: sql<number>`coalesce(sum(${nutritionEntries.protein}), 0)::float`,
        carbs: sql<number>`coalesce(sum(${nutritionEntries.carbs}), 0)::float`,
        fat: sql<number>`coalesce(sum(${nutritionEntries.fat}), 0)::float`,
      })
      .from(nutritionEntries)
      .where(inRange)
      .groupBy(nutritionEntries.day),
    db
      .select({
        name: sql<string>`min(${nutritionEntries.name})`,
        emoji: sql<string | null>`min(${nutritionEntries.emoji})`,
        count: sql<number>`count(*)::int`,
        calories: sql<number>`coalesce(sum(${nutritionEntries.calories}), 0)::float`,
      })
      .from(nutritionEntries)
      .where(inRange)
      .groupBy(sql`lower(${nutritionEntries.name})`)
      .orderBy(sql`count(*) desc`, sql`sum(${nutritionEntries.calories}) desc`)
      .limit(8),
    db
      .select({ day: nutritionEntries.day, meal: nutritionEntries.meal, calories: sql<number>`coalesce(sum(${nutritionEntries.calories}), 0)::float` })
      .from(nutritionEntries)
      .where(inRange)
      .groupBy(nutritionEntries.day, nutritionEntries.meal),
    getGoals(db, userId),
  ]);
  // The streak is not bound by the range: every logged day of the last year counts.
  const streakRows = await db
    .selectDistinct({ day: nutritionEntries.day })
    .from(nutritionEntries)
    .where(and(eq(nutritionEntries.userId, userId), gte(nutritionEntries.day, addDays(last, -400)), lte(nutritionEntries.day, last)));
  const totals: DayTotal[] = dayRows.map((row) => ({ ...row, calories: Number(row.calories), protein: Number(row.protein), carbs: Number(row.carbs), fat: Number(row.fat) }));
  // The last day of the range is today, still going.
  const stats = buildStats(totals, last, count, goals, last);
  // Same days as the averages: today is left out while other days exist.
  const skipToday = stats.averagedDays < stats.loggedDays;
  const days = Math.max(1, stats.averagedDays);
  const meals = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 } as Record<MealSlot, number>;
  for (const row of mealRows) if (!(skipToday && row.day === last)) meals[row.meal] += Number(row.calories);
  for (const meal of Object.keys(meals) as MealSlot[]) meals[meal] = Math.round(meals[meal] / days);
  return {
    ...stats,
    streak: streakFrom(new Set(streakRows.map((row) => row.day)), last),
    goals,
    topFoods: foodRows.map((row) => ({ name: row.name, emoji: row.emoji, count: row.count, calories: Math.round(Number(row.calories)) })),
    meals,
  };
}

// --- The shared food database -------------------------------------------------

/** Not offered as servings: "grams" and "kilogram", which the weight units already cover. */
const WEIGHT_MEASURES = [700, 2000];

const toBaseFood = (food: typeof nutritionBaseFoods.$inferSelect, servings: Serving[]): BaseFoodView => ({
  id: food.id,
  slug: food.slug,
  category: food.category,
  nameHe: food.nameHe,
  nameEn: food.nameEn,
  emoji: food.emoji,
  per100: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
  servings,
  sourceUrl: food.sourceUrl,
  source: food.sourceKey,
  brand: food.brand,
  barcode: food.barcode,
  autoTranslated: { he: food.nameHeAuto, en: food.nameEnAuto },
  incomplete: food.incomplete,
});

async function withServings(db: Database, foods: (typeof nutritionBaseFoods.$inferSelect)[]): Promise<BaseFoodView[]> {
  if (foods.length === 0) return [];
  const servings = await db
    .select()
    .from(nutritionBaseFoodServings)
    .where(
      and(
        inArray(
          nutritionBaseFoodServings.foodId,
          foods.map((food) => food.id),
        ),
        or(isNull(nutritionBaseFoodServings.measureCode), notInArray(nutritionBaseFoodServings.measureCode, WEIGHT_MEASURES)),
      ),
    )
    .orderBy(asc(nutritionBaseFoodServings.sort), asc(nutritionBaseFoodServings.key));
  const byFood = new Map<string, Serving[]>();
  for (const serving of servings) {
    const list = byFood.get(serving.foodId) ?? [];
    list.push({ key: serving.key, labelHe: serving.labelHe, labelEn: serving.labelEn, grams: serving.grams });
    byFood.set(serving.foodId, list);
  }
  return foods.map((food) => toBaseFood(food, byFood.get(food.id) ?? []));
}

/**
 * The hand-picked common foods, ordered by category then English name. Older apps download this
 * whole list, so it must stay small; everything else is reached through searchFoods().
 */
export async function listBaseFoods(db: Database): Promise<BaseFoodView[]> {
  return withServings(db, await db.select().from(nutritionBaseFoods).where(eq(nutritionBaseFoods.curated, true)).orderBy(asc(nutritionBaseFoods.category), asc(nutritionBaseFoods.nameEn)));
}

/** Base foods by id, in the order asked for; unknown ids are left out. */
export async function getBaseFoods(db: Database, ids: readonly string[]): Promise<BaseFoodView[]> {
  if (ids.length === 0) return [];
  const foods = await withServings(db, await db.select().from(nutritionBaseFoods).where(inArray(nutritionBaseFoods.id, [...ids])));
  const byId = new Map(foods.map((food) => [food.id, food]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function getBaseFood(db: Database, id: string): Promise<BaseFoodView | null> {
  return (await getBaseFoods(db, [id]))[0] ?? null;
}

export async function getBaseFoodByBarcode(db: Database, barcode: string): Promise<BaseFoodView | null> {
  const [food] = await withServings(db, await db.select().from(nutritionBaseFoods).where(eq(nutritionBaseFoods.barcode, barcode)));
  return food ?? null;
}
