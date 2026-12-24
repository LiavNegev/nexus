import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseFoodLog, scaleExact } from "./nutrition";
import { addEntry, createFood, getBaseFood, getNutritionDay, getNutritionReport, listBaseFoods, listFoods, updateEntry } from "./nutrition-store";

// Needs Postgres (TEST_DATABASE_URL); skipped otherwise.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("serving or weight logging (real database)", () => {
  let t: TestDatabase;
  const userId = "n-user";
  const day = "2026-06-10";
  let breadId = "";

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.db.insert(schema.user).values({ id: userId, name: "N", email: "n@example.test" });
    const [bread] = await t.db
      .insert(schema.nutritionBaseFoods)
      .values({ slug: "bread-white", curated: true, category: "grains", nameHe: "לחם לבן", nameEn: "White bread", emoji: "🍞", calories: 250, protein: 9, carbs: 48, fat: 3, source: "test", sourceUrl: "https://example.test/1" })
      .returning();
    breadId = bread!.id;
    await t.db.insert(schema.nutritionBaseFoodServings).values({ foodId: breadId, key: "slice", labelHe: "פרוסה", labelEn: "slice", grams: 30 });
  });

  afterAll(async () => {
    await t?.drop();
  });

  it("lists base foods with their servings", async () => {
    const foods = await listBaseFoods(t.db);
    expect(foods).toHaveLength(1);
    expect(foods[0]).toMatchObject({ slug: "bread-white", nameHe: "לחם לבן", nameEn: "White bread", per100: { calories: 250 }, servings: [{ key: "slice", grams: 30 }] });
  });

  it("logs by serving and by weight; the day adds up the same either way", async () => {
    const bread = (await getBaseFood(t.db, breadId))!;
    const slices = baseFoodLog(bread, "serving", 2, "slice")!;
    const grams = baseFoodLog(bread, "weight", 60)!;
    for (const log of [slices, grams]) {
      await addEntry(t.db, userId, {
        day,
        meal: "breakfast",
        name: bread.nameHe,
        emoji: bread.emoji,
        amount: log.amount,
        unit: log.unit,
        unitLabel: log.serving?.labelHe ?? null,
        per: log.per,
        logMode: log.mode,
        baseFoodId: bread.id,
        servingKey: log.serving?.key ?? null,
        servingGrams: log.serving?.grams ?? null,
      });
    }
    const view = await getNutritionDay(t.db, userId, day, day);
    expect(view.entries).toHaveLength(2);
    const [a, b] = view.entries;
    expect(a).toMatchObject({ logMode: "serving", unit: "unit", amount: 2, servingKey: "slice", servingGrams: 30, names: { he: "לחם לבן", en: "White bread" }, unitLabels: { he: "פרוסה", en: "slice" } });
    expect(b).toMatchObject({ logMode: "weight", unit: "g", amount: 60, servingKey: null, names: { he: "לחם לבן", en: "White bread" }, unitLabels: null });
    expect(a!.calories).toBeCloseTo(b!.calories, 10);
    expect(view.totals.calories).toBe(300);
    const report = await getNutritionReport(t.db, userId, day, 7);
    expect(report.days.at(-1)!.calories).toBeCloseTo(300);
    // A base food logged both ways is one recent food, offered the way it was last logged.
    expect(view.recent.filter((food) => food.baseFoodId === breadId)).toHaveLength(1);
  });

  it("an entry without a mode (an older app) gets one from its unit, and totals stay as computed", async () => {
    await addEntry(t.db, userId, { day: "2026-06-11", meal: "lunch", name: "Soup", emoji: null, amount: 300, unit: "g", unitLabel: null, per: { calories: 40, protein: 2, carbs: 5, fat: 1 } });
    await addEntry(t.db, userId, { day: "2026-06-11", meal: "lunch", name: "Pita", emoji: null, amount: 1, unit: "unit", unitLabel: "pita", per: { calories: 240, protein: 8, carbs: 49, fat: 1 } });
    const view = await getNutritionDay(t.db, userId, "2026-06-11", "2026-06-11");
    expect(view.entries.map((entry) => entry.logMode)).toEqual(["weight", "serving"]);
    expect(view.entries.every((entry) => entry.names === null && entry.baseFoodId === null)).toBe(true);
    expect(view.totals.calories).toBe(Math.round(scaleExact({ calories: 40, protein: 0, carbs: 0, fat: 0 }, "g", 300).calories + 240));
  });

  it("changing a serving entry's amount scales its totals", async () => {
    const view = await getNutritionDay(t.db, userId, day, day);
    const serving = view.entries.find((entry) => entry.logMode === "serving")!;
    await updateEntry(t.db, userId, serving.id, { amount: 3 });
    const after = await getNutritionDay(t.db, userId, day, day);
    expect(after.entries.find((entry) => entry.id === serving.id)!.calories).toBeCloseTo(225);
  });

  it("user foods are separate from the base foods", async () => {
    await createFood(t.db, userId, { name: "My bread", emoji: null, unit: "g", unitLabel: null, serving: 50, calories: 260, protein: 9, carbs: 50, fat: 3 });
    expect(await listFoods(t.db, userId)).toHaveLength(1);
    expect(await listBaseFoods(t.db)).toHaveLength(1);
  });
});
