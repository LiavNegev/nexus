import { schema, type Database } from "@panel/db";
import type { FoodUnit, MealSlot } from "@panel/db/schema";
import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { addDays, buildStats, perBasis, scaleExact, streakFrom, sumNutrients, type DayTotal, type Goals, type Nutrients, type NutritionStats } from "./nutrition";

const { nutritionEntries, nutritionFoods, nutritionGoals } = schema;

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

const toEntry = (row: typeof nutritionEntries.$inferSelect): EntryView => ({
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
  const byKey = new Map<string, RecentFood & { last: number }>();
  for (const row of rows) {
    const key = row.foodId ? `f:${row.foodId}` : row.builtinKey ? `b:${row.builtinKey}` : `n:${row.name.toLowerCase()}|${row.unit}`;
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
  const entries = rows.map(toEntry);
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
