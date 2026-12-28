import { schema, type Database } from "@panel/db";
import type { FoodUnit, MealSlot, SavedMealKind, UnitKind } from "@panel/db/schema";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { baseFoodLog, mealFacts, modeOfUnit, perInUnit, plausibleWeighed, scaleExact, sumNutrients, type MealFacts, type Nutrients } from "./nutrition";
import { addEntry, getBaseFoods, listFoods, MEAL_PORTION } from "./nutrition-store";

const { nutritionMeals, nutritionMealItems } = schema;

// Saved meals and recipes: several foods logged together, as one entry with the totals of some
// portions or grams. A recipe is a saved meal with instructions and a cooked weight. Each item keeps the numbers it was saved with, so a meal never changes by
// itself; saving the meal again takes the foods' current values.

export interface MealItemView extends Nutrients {
  id: string;
  foodId: string | null;
  baseFoodId: string | null;
  name: string;
  /** For base foods: both languages. */
  names: { he: string; en: string } | null;
  emoji: string | null;
  amount: number;
  unit: FoodUnit;
  unitLabel: string | null;
  unitLabels: { he: string; en: string } | null;
  unitKind: UnitKind | null;
  servingKey: string | null;
  servingGrams: number | null;
}

export interface SavedMealView {
  id: string;
  name: string;
  emoji: string | null;
  portions: number;
  favorite: boolean;
  items: MealItemView[];
  /** Everything together. */
  totals: Nutrients;
  perPortion: Nutrients;
  /** Weight of one portion; null when some item has no known weight. */
  portionGrams: number | null;
  kind: SavedMealKind;
  instructions: string | null;
  /** The cooked weight as typed; null = not given. */
  finalWeight: number | null;
  slot: MealSlot | null;
  /** Weight of everything: finalWeight, else the ingredients' sum, else null. */
  totalGrams: number | null;
  /** Per 100 g, not rounded; null when the weight is not known. */
  per100: Nutrients | null;
  /** Everything together, not rounded, for exact previews. */
  exactTotals: Nutrients;
  /** A recipe without a final weight: per-100 g values assume nothing evaporated. */
  weightEstimated: boolean;
  itemsWithoutWeight: number;
}

export interface MealItemInput {
  foodId?: string | null;
  baseFoodId?: string | null;
  servingKey?: string | null;
  name: string;
  emoji?: string | null;
  amount: number;
  unit: FoodUnit;
  unitLabel?: string | null;
  unitKind?: UnitKind | null;
  /** Per 100 g/ml or per unit; used only when neither foodId nor baseFoodId gives the values. */
  per?: Nutrients | null;
}

export interface MealInput {
  name: string;
  emoji: string | null;
  portions: number;
  favorite?: boolean;
  // Undefined = unchanged (an older app replaces a recipe without knowing these).
  kind?: SavedMealKind;
  instructions?: string | null;
  finalWeight?: number | null;
  slot?: MealSlot | null;
  items: MealItemInput[];
}

type ItemRow = typeof nutritionMealItems.$inferSelect;
export type MealError = "unknown_food" | "unknown_serving" | "unit_mismatch" | "implausible_weight";

const itemGrams = (item: Pick<ItemRow, "unit" | "amount" | "servingGrams">) => (item.unit === "unit" ? (item.servingGrams ? item.amount * item.servingGrams : null) : item.amount);

type ItemNumbers = Pick<ItemRow, "unit" | "amount" | "servingGrams" | keyof Nutrients>;

const factsOf = (items: readonly ItemNumbers[], portions: number, finalWeight: number | null): MealFacts =>
  mealFacts(
    items.map((item) => ({ calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat, grams: itemGrams(item) })),
    portions,
    finalWeight,
  );

export async function listMeals(db: Database, userId: string): Promise<SavedMealView[]> {
  const meals = await db.select().from(nutritionMeals).where(eq(nutritionMeals.userId, userId)).orderBy(desc(nutritionMeals.favorite), asc(nutritionMeals.name));
  if (meals.length === 0) return [];
  const items = await db
    .select()
    .from(nutritionMealItems)
    .where(
      inArray(
        nutritionMealItems.mealId,
        meals.map((meal) => meal.id),
      ),
    )
    .orderBy(asc(nutritionMealItems.sort));
  const bases = new Map((await getBaseFoods(db, [...new Set(items.flatMap((item) => item.baseFoodId ?? []))])).map((food) => [food.id, food]));
  return meals.map((meal) => {
    const rows = items.filter((item) => item.mealId === meal.id);
    const facts = factsOf(rows, meal.portions, meal.finalWeight);
    return {
      id: meal.id,
      name: meal.name,
      emoji: meal.emoji,
      portions: meal.portions,
      favorite: meal.favorite,
      items: rows.map(({ mealId: _mealId, sort: _sort, ...item }) => {
        void _mealId;
        void _sort;
        const base = item.baseFoodId ? bases.get(item.baseFoodId) : undefined;
        const serving = base?.servings.find((candidate) => candidate.key === item.servingKey);
        return { ...item, names: base ? { he: base.nameHe, en: base.nameEn } : null, unitLabels: serving ? { he: serving.labelHe, en: serving.labelEn } : null };
      }),
      totals: sumNutrients([facts.totals]),
      perPortion: sumNutrients([facts.perPortion]),
      portionGrams: facts.portionGrams,
      kind: meal.kind,
      instructions: meal.instructions,
      finalWeight: meal.finalWeight,
      slot: meal.slot,
      totalGrams: facts.totalGrams,
      per100: facts.per100,
      exactTotals: facts.totals,
      weightEstimated: meal.kind === "recipe" && facts.weightFromParts && facts.totalGrams !== null,
      itemsWithoutWeight: facts.partsWithoutWeight,
    };
  });
}

/** Values of every item from its food, as they are now. */
async function resolveItems(db: Database, userId: string, items: readonly MealItemInput[], previous: readonly ItemRow[]): Promise<Omit<ItemRow, "id" | "mealId">[] | MealError> {
  const own = new Map((await listFoods(db, userId)).map((food) => [food.id, food]));
  const bases = new Map((await getBaseFoods(db, [...new Set(items.flatMap((item) => item.baseFoodId ?? []))])).map((food) => [food.id, food]));
  const out: Omit<ItemRow, "id" | "mealId">[] = [];
  for (const [sort, item] of items.entries()) {
    const common = { sort, name: item.name, emoji: item.emoji ?? null, amount: item.amount, unit: item.unit, foodId: null, baseFoodId: null, unitLabel: item.unit === "unit" ? (item.unitLabel ?? null) : null, unitKind: item.unit === "unit" ? (item.unitKind ?? null) : null, servingKey: null, servingGrams: null };
    if (item.baseFoodId) {
      const food = bases.get(item.baseFoodId);
      if (!food) return "unknown_food";
      const log = baseFoodLog(food, modeOfUnit(item.unit), item.amount, item.servingKey);
      if (!log) return "unknown_serving";
      if (log.unit !== item.unit) return "unit_mismatch";
      out.push({ ...common, baseFoodId: food.id, emoji: common.emoji ?? food.emoji, unitKind: null, unitLabel: log.serving ? (item.unitLabel ?? log.serving.labelHe) : null, servingKey: log.serving?.key ?? null, servingGrams: log.serving?.grams ?? null, ...scaleExact(log.per, log.unit, log.amount) });
    } else if (item.foodId) {
      const food = own.get(item.foodId);
      if (!food) return "unknown_food";
      const per = perInUnit(food, food.unit, food.unitWeight, item.unit);
      if (!per) return "unit_mismatch";
      out.push({ ...common, foodId: food.id, emoji: common.emoji ?? food.emoji, unitLabel: item.unit === "unit" ? food.unitLabel : null, unitKind: item.unit === "unit" ? food.unitKind : null, servingGrams: food.unitWeight, ...scaleExact(per, item.unit, item.amount) });
    } else if (item.per) {
      // A typed item, or one whose food was deleted since: it keeps the weight it had.
      const before = previous.find((row) => row.name === item.name && row.unit === item.unit);
      out.push({ ...common, servingGrams: before?.servingGrams ?? null, ...scaleExact(item.per, item.unit, item.amount) });
    } else return "unknown_food";
  }
  return out;
}

export async function saveMeal(db: Database, userId: string, input: MealInput, id?: string): Promise<{ id: string } | "not_found" | MealError> {
  let previous: ItemRow[] = [];
  let finalWeight = input.finalWeight ?? null;
  if (id) {
    const [meal] = await db.select({ id: nutritionMeals.id, finalWeight: nutritionMeals.finalWeight }).from(nutritionMeals).where(and(eq(nutritionMeals.id, id), eq(nutritionMeals.userId, userId)));
    if (!meal) return "not_found";
    if (input.finalWeight === undefined) finalWeight = meal.finalWeight;
    previous = await db.select().from(nutritionMealItems).where(eq(nutritionMealItems.mealId, id));
  }
  const items = await resolveItems(db, userId, input.items, previous);
  if (typeof items === "string") return items;
  // Lighter than the food in it: a typing mistake (80 for 800) that would log absurd values.
  if (input.finalWeight) {
    const { per100 } = factsOf(items, input.portions, finalWeight);
    if (per100 && !plausibleWeighed(per100)) return "implausible_weight";
  }
  return db.transaction(async (tx) => {
    const values = { name: input.name, emoji: input.emoji, portions: input.portions, favorite: input.favorite, kind: input.kind, instructions: input.instructions, finalWeight: input.finalWeight, slot: input.slot, updatedAt: new Date() };
    let mealId = id;
    if (mealId) {
      await tx.update(nutritionMeals).set(values).where(eq(nutritionMeals.id, mealId));
      await tx.delete(nutritionMealItems).where(eq(nutritionMealItems.mealId, mealId));
    } else {
      const [row] = await tx.insert(nutritionMeals).values({ userId, ...values }).returning({ id: nutritionMeals.id });
      mealId = row!.id;
    }
    await tx.insert(nutritionMealItems).values(items.map((item) => ({ ...item, mealId: mealId! })));
    return { id: mealId };
  });
}

export async function setMealFavorite(db: Database, userId: string, id: string, favorite: boolean): Promise<boolean> {
  const rows = await db.update(nutritionMeals).set({ favorite }).where(and(eq(nutritionMeals.id, id), eq(nutritionMeals.userId, userId))).returning({ id: nutritionMeals.id });
  return rows.length > 0;
}

/** Deletes a saved meal; what was logged from it stays. */
export async function deleteMeal(db: Database, userId: string, id: string): Promise<boolean> {
  const rows = await db.delete(nutritionMeals).where(and(eq(nutritionMeals.id, id), eq(nutritionMeals.userId, userId))).returning({ id: nutritionMeals.id });
  return rows.length > 0;
}

export async function duplicateMeal(db: Database, userId: string, id: string, name?: string): Promise<string | null> {
  const [meal] = await db.select().from(nutritionMeals).where(and(eq(nutritionMeals.id, id), eq(nutritionMeals.userId, userId)));
  if (!meal) return null;
  const items = await db.select().from(nutritionMealItems).where(eq(nutritionMealItems.mealId, id));
  return db.transaction(async (tx) => {
    const [copy] = await tx.insert(nutritionMeals).values({ userId, name: name ?? meal.name, emoji: meal.emoji, portions: meal.portions, kind: meal.kind, instructions: meal.instructions, finalWeight: meal.finalWeight, slot: meal.slot }).returning({ id: nutritionMeals.id });
    const rows = items.map(({ id: _id, ...item }) => {
      void _id;
      return { ...item, mealId: copy!.id };
    });
    if (rows.length > 0) await tx.insert(nutritionMealItems).values(rows);
    return copy!.id;
  });
}

/** Logs `grams` or `portions` of a saved meal as one entry. Grams need the meal's weight to be known. */
export async function logMeal(db: Database, userId: string, id: string, log: { day: string; meal: MealSlot; eatenAt: Date; portions: number; grams?: number }): Promise<"ok" | "not_found" | "unknown_weight"> {
  const [meal] = await db.select().from(nutritionMeals).where(and(eq(nutritionMeals.id, id), eq(nutritionMeals.userId, userId)));
  if (!meal) return "not_found";
  const items = await db.select().from(nutritionMealItems).where(eq(nutritionMealItems.mealId, id));
  const facts = factsOf(items, meal.portions, meal.finalWeight);
  const weighed = log.grams !== undefined;
  if (weighed && !facts.per100) return "unknown_weight";
  await addEntry(db, userId, {
    day: log.day,
    meal: log.meal,
    eatenAt: log.eatenAt,
    name: meal.name,
    emoji: meal.emoji ?? "🍽️",
    amount: log.grams ?? log.portions,
    unit: weighed ? "g" : "unit",
    unitLabel: weighed ? null : MEAL_PORTION.unitLabel,
    unitKind: weighed ? null : MEAL_PORTION.unitKind,
    per: weighed ? facts.per100! : facts.perPortion,
    // Kept on both, so the entry can later be switched between grams and portions.
    servingGrams: facts.portionGrams,
    savedMealId: meal.id,
  });
  return "ok";
}
