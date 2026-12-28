import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { duplicateMeal, listMeals, logMeal, saveMeal, type MealInput } from "./nutrition-meals";
import { searchFoods } from "./nutrition-search";
import { getNutritionDay, updateEntry } from "./nutrition-store";

// Needs Postgres (TEST_DATABASE_URL); skipped otherwise.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("recipes and saved meals as one food (real database)", () => {
  let t: TestDatabase;
  const userId = "r-user";
  const day = "2026-06-10";
  const at = new Date("2026-06-10T12:00:00Z");
  let id = "";

  const recipe: MealInput = {
    name: "אורז חגיגי",
    emoji: "🍚",
    portions: 4,
    kind: "recipe",
    instructions: "Boil.\nRest.",
    finalWeight: 800,
    slot: "lunch",
    items: [
      { name: "Rice", amount: 300, unit: "g", per: { calories: 360, protein: 7, carbs: 80, fat: 1 } },
      { name: "Oil", amount: 20, unit: "ml", per: { calories: 800, protein: 0, carbs: 0, fat: 90 } },
    ],
  };
  const total = 300 * 3.6 + 20 * 8;
  const only = async () => (await listMeals(t.db, userId)).find((meal) => meal.id === id)!;

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.db.insert(schema.user).values({ id: userId, name: "R", email: "r@example.test" });
    const saved = await saveMeal(t.db, userId, recipe);
    if (typeof saved === "string") throw new Error(saved);
    id = saved.id;
  });
  afterAll(async () => {
    await t?.drop();
  });

  it("knows its values per 100 g and per serving", async () => {
    const meal = await only();
    expect(meal).toMatchObject({ kind: "recipe", instructions: "Boil.\nRest.", finalWeight: 800, slot: "lunch", totalGrams: 800, portionGrams: 200, weightEstimated: false });
    expect(meal.per100!.calories).toBeCloseTo(total / 8);
    expect(meal.perPortion.calories).toBe(Math.round(total / 4));
  });

  it("logs by grams and by servings alike, and an entry switches between them", async () => {
    expect(await logMeal(t.db, userId, id, { day, meal: "lunch", eatenAt: at, portions: 1, grams: 200 })).toBe("ok");
    expect(await logMeal(t.db, userId, id, { day, meal: "dinner", eatenAt: at, portions: 1 })).toBe("ok");
    const { entries } = await getNutritionDay(t.db, userId, day, day);
    const [grams, portion] = entries;
    expect(grams).toMatchObject({ unit: "g", amount: 200, savedMealId: id, servingGrams: 200 });
    expect(portion).toMatchObject({ unit: "unit", amount: 1, unitKind: "serving" });
    expect(grams!.calories).toBeCloseTo(portion!.calories, 3);
    expect(await updateEntry(t.db, userId, grams!.id, { unit: "unit" })).toBe("ok");
    const after = (await getNutritionDay(t.db, userId, day, day)).entries.find((entry) => entry.id === grams!.id)!;
    expect(after).toMatchObject({ unit: "unit", amount: 1, unitKind: "serving", unitLabel: "מנה" });
    expect(after.calories).toBeCloseTo(portion!.calories, 3);
  });

  it("is found by the search only when asked for", async () => {
    expect((await searchFoods(t.db, userId, "אורז")).items).toHaveLength(0);
    const page = await searchFoods(t.db, userId, "חגיגי אורז", 0, 30, true);
    expect(page).toMatchObject({ total: 1, nextOffset: null });
    expect(page.items[0]).toMatchObject({ kind: "meal", food: { id } });
    expect((await searchFoods(t.db, "someone-else", "אורז", 0, 30, true)).total).toBe(0);
  });

  it("an app that does not know recipes replaces it without losing the recipe", async () => {
    const { kind: _k, instructions: _i, finalWeight: _f, slot: _s, ...old } = recipe;
    void [_k, _i, _f, _s];
    expect(await saveMeal(t.db, userId, { ...old, name: "Rice 2" }, id)).toEqual({ id });
    expect(await only()).toMatchObject({ name: "Rice 2", kind: "recipe", instructions: "Boil.\nRest.", finalWeight: 800, slot: "lunch" });
  });

  it("a copy is a whole recipe, and clearing the cooked weight marks an estimate", async () => {
    const copy = await duplicateMeal(t.db, userId, id, "Copy");
    expect((await listMeals(t.db, userId)).find((meal) => meal.id === copy)).toMatchObject({ kind: "recipe", finalWeight: 800, instructions: "Boil.\nRest." });
    await saveMeal(t.db, userId, { ...recipe, finalWeight: null }, id);
    expect(await only()).toMatchObject({ totalGrams: 320, weightEstimated: true });
  });

  it("refuses a cooked weight smaller than the food, and grams of something never weighed", async () => {
    expect(await saveMeal(t.db, userId, { ...recipe, finalWeight: 80 }, id)).toBe("implausible_weight");
    const eggs = await saveMeal(t.db, userId, { name: "Eggs", emoji: null, portions: 1, items: [{ name: "Egg", amount: 2, unit: "unit", per: { calories: 72, protein: 6, carbs: 0, fat: 5 } }] });
    if (typeof eggs === "string") throw new Error(eggs);
    expect(await logMeal(t.db, userId, eggs.id, { day, meal: "snack", eatenAt: at, portions: 1, grams: 50 })).toBe("unknown_weight");
    expect((await listMeals(t.db, userId)).find((meal) => meal.id === eggs.id)).toMatchObject({ kind: "meal", per100: null, itemsWithoutWeight: 1, weightEstimated: false });
  });
});
