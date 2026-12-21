import { schema, type Database } from "@panel/db";
import type { BaseFoodCategory, FoodUnit, LogMode, MealSlot } from "@panel/db/schema";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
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

const { nutritionBaseFoods, nutritionBaseFoodServings, nutritionEntries, nutritionFoods, nutritionGoals } = schema;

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
}

export interface FoodView extends Nutrients {
  id: string;
  name: string;
  emoji: string | null;
  unit: FoodUnit;
  unitLabel: string | null;
  serving: number;
  favorite: boolean;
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
  ...localizedOf(row, lookup),
});

const toFood = (row: typeof nutritionFoods.$inferSelect): FoodView => ({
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
          : `n:${row.name.toLowerCase()}|${row.unit}`;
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
      ...localizedOf(row, lookup),
      last: row.eatenAt.getTime(),
    });
  }
  return [...byKey.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, RECENT_LIMIT)
    .map(({ last: _last, ...food }) => {
      void _last;
      return food;
    });
}

export async function getNutritionDay(db: Database, userId: string, day: string, today: string): Promise<NutritionDay> {
  const [rows, goals, foods, recent] = await Promise.all([
    db
      .select()
      .from(nutritionEntries)
      .where(and(eq(nutritionEntries.userId, userId), eq(nutritionEntries.day, day)))
      .orderBy(asc(nutritionEntries.eatenAt), asc(nutritionEntries.createdAt)),
    getGoals(db, userId),
    listFoods(db, userId),
    recentFoods(db, userId),
  ]);
  const lookup = await baseFoodNames(db, rows);
  const entries = rows.map((row) => toEntry(row, lookup));
  return { day, today, entries, totals: sumNutrients(entries), goals, foods, recent };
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
    })
    .returning({ id: nutritionEntries.id });
  return row!.id;
}

/** Changes the amount (totals follow in proportion), the meal or the day. False when not found. */
export async function updateEntry(db: Database, userId: string, id: string, patch: { amount?: number; meal?: MealSlot; day?: string }): Promise<boolean> {
  const [row] = await db
    .select()
    .from(nutritionEntries)
    .where(and(eq(nutritionEntries.id, id), eq(nutritionEntries.userId, userId)));
  if (!row) return false;
  const set: Partial<typeof nutritionEntries.$inferInsert> = {};
  if (patch.meal) set.meal = patch.meal;
  if (patch.day) set.day = patch.day;
  if (patch.amount !== undefined && patch.amount !== row.amount) {
    Object.assign(set, { amount: patch.amount, ...scaleExact(perBasis(row, row.unit, row.amount), row.unit, patch.amount) });
  }
  if (Object.keys(set).length > 0) await db.update(nutritionEntries).set(set).where(eq(nutritionEntries.id, id));
  return true;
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

/** Every base food with its servings, ordered by category then English name. */
export async function listBaseFoods(db: Database): Promise<BaseFoodView[]> {
  const [foods, servings] = await Promise.all([
    db.select().from(nutritionBaseFoods).orderBy(asc(nutritionBaseFoods.category), asc(nutritionBaseFoods.nameEn)),
    db.select().from(nutritionBaseFoodServings).orderBy(asc(nutritionBaseFoodServings.sort), asc(nutritionBaseFoodServings.key)),
  ]);
  const byFood = new Map<string, Serving[]>();
  for (const serving of servings) {
    const list = byFood.get(serving.foodId) ?? [];
    list.push({ key: serving.key, labelHe: serving.labelHe, labelEn: serving.labelEn, grams: serving.grams });
    byFood.set(serving.foodId, list);
  }
  return foods.map((food) => ({
    id: food.id,
    slug: food.slug,
    category: food.category,
    nameHe: food.nameHe,
    nameEn: food.nameEn,
    emoji: food.emoji,
    per100: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
    servings: byFood.get(food.id) ?? [],
    sourceUrl: food.sourceUrl,
  }));
}

export async function getBaseFood(db: Database, id: string): Promise<BaseFoodView | null> {
  const [food] = await db.select().from(nutritionBaseFoods).where(eq(nutritionBaseFoods.id, id));
  if (!food) return null;
  const servings = await db
    .select()
    .from(nutritionBaseFoodServings)
    .where(eq(nutritionBaseFoodServings.foodId, id))
    .orderBy(asc(nutritionBaseFoodServings.sort), asc(nutritionBaseFoodServings.key));
  return {
    id: food.id,
    slug: food.slug,
    category: food.category,
    nameHe: food.nameHe,
    nameEn: food.nameEn,
    emoji: food.emoji,
    per100: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
    servings: servings.map((serving) => ({ key: serving.key, labelHe: serving.labelHe, labelEn: serving.labelEn, grams: serving.grams })),
    sourceUrl: food.sourceUrl,
  };
}
