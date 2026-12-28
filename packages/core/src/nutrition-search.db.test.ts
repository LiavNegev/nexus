import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteMeal, listMeals, logMeal, saveMeal } from "./nutrition-meals";
import { findBarcode, searchColumns, searchFoods } from "./nutrition-search";
import { addEntry, createFood, deleteFood, duplicateFood, getNutritionDay, setFavorite, updateEntry, updateFood } from "./nutrition-store";

const suite = testDatabaseUrl ? describe : describe.skip;

suite("food search, barcodes, saved meals (real database)", () => {
  let t: TestDatabase;
  const userId = "s-user";
  const other = "s-other";
  const day = "2026-06-10";
  const id: Record<string, string> = {};

  const base = async (slug: string, nameHe: string, nameEn: string, extra: Partial<typeof schema.nutritionBaseFoods.$inferInsert> = {}) => {
    const [row] = await t.db
      .insert(schema.nutritionBaseFoods)
      .values({ slug, category: "dairy", nameHe, nameEn, calories: 100, protein: 10, carbs: 5, fat: 4, source: "test", sourceUrl: "https://example.test", ...searchColumns({ nameHe, nameEn, brand: extra.brand ?? null, barcode: extra.barcode ?? null }), ...extra })
      .returning();
    id[slug] = row!.id;
  };
  const names = async (query: string) => (await searchFoods(t.db, userId, query)).items.map((item) => (item.kind === "base" ? item.food.nameEn : item.food.name));

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.db.insert(schema.user).values([{ id: userId, name: "S", email: "s@example.test" }, { id: other, name: "O", email: "o@example.test" }]);
    await base("cottage", "קוטג' 5% שומן, תנובה", "Cheese, cottage, 5% fat");
    await base("cheddar", "גבינה צהובה 32% שומן, צ'דר", "Cheese, yellow, cheddar");
    await base("emek", "גבינה צהובה 28% שומן, עמק", "Cheese, yellow, Emek");
    await base("milk", "חלב 3% שומן", "Milk, cow, 3% fat", { curated: true });
    await base("halva", "חלבה", "Halva");
    await base("bar", "חטיף שוקולד חלב", "Milk chocolate bar", { sourceKey: "off", brand: "Elite", barcode: "7290000000017" });
    await base("percent", "משקה 100% פרי", "Drink_100% fruit");
    await t.db.insert(schema.nutritionBaseFoodServings).values({ foodId: id.cheddar!, key: "m500", labelHe: "פרוסה", labelEn: "slice", grams: 28, measureCode: 500 });
    await t.db.insert(schema.nutritionBaseFoodServings).values({ foodId: id.cheddar!, key: "m700", labelHe: "גרמים", labelEn: "grams", grams: 1, measureCode: 700 });
  });
  afterAll(async () => {
    await t?.drop();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("finds both languages, partial words, any order, with or without apostrophes", async () => {
    for (const query of ["קוטג", "קוטג'", "קוטג׳", "cottage", "COTT", "תנובה קוט"]) expect(await names(query)).toEqual(["Cheese, cottage, 5% fat"]);
    expect((await names("צהובה גבינה")).sort()).toEqual(["Cheese, yellow, Emek", "Cheese, yellow, cheddar"]);
    expect(await names("צדר")).toEqual(["Cheese, yellow, cheddar"]);
    expect(await names("elite")).toEqual(["Milk chocolate bar"]);
    expect(await names("7290000000017")).toEqual(["Milk chocolate bar"]);
    expect(await names("אין כזה")).toEqual([]);
    expect(await names("  ")).toEqual([]);
  });

  it("puts the plain food before longer names, and treats % and _ as text", async () => {
    expect((await names("חלב"))[0]).toBe("Milk, cow, 3% fat");
    expect((await names("חלב")).at(-1)).toBe("Halva");
    expect((await names("milk"))[0]).toBe("Milk, cow, 3% fat");
    expect(await names("%")).toEqual([]);
  });

  it("pages without repeats, own foods first, and never shows another user's foods", async () => {
    await createFood(t.db, userId, { name: "החלב שלי", altName: "My milk", emoji: null, unit: "g", unitLabel: null, serving: 100, calories: 50, protein: 3, carbs: 5, fat: 2 });
    await createFood(t.db, other, { name: "חלב סודי", emoji: null, unit: "g", unitLabel: null, serving: 100, calories: 50, protein: 3, carbs: 5, fat: 2 });
    const all = await searchFoods(t.db, userId, "חלב");
    expect(all.items[0]).toMatchObject({ kind: "mine", food: { name: "החלב שלי" } });
    const paged: string[] = [];
    for (let offset: number | null = 0; offset !== null; ) {
      const page: Awaited<ReturnType<typeof searchFoods>> = await searchFoods(t.db, userId, "חלב", offset, 1);
      expect(page.total).toBe(all.total);
      paged.push(...page.items.map((item) => item.food.id));
      offset = page.nextOffset;
    }
    expect(paged).toEqual(all.items.map((item) => item.food.id));
    expect(await names("my milk")).toEqual(["החלב שלי"]);
    expect(JSON.stringify(all)).not.toContain("סודי");
  });

  it("does not offer grams as a serving", async () => {
    const hit = (await searchFoods(t.db, userId, "צדר")).items[0]!;
    expect(hit.kind === "base" && hit.food.servings.map((serving) => serving.key)).toEqual(["m500"]);
  });

  it("looks a barcode up here first, then at Open Food Facts, and keeps what it found", async () => {
    const fetched = vi.fn(async () => Response.json({ status: 1, product: { code: "7290000000024", product_name: "במבה", nutriments: { "energy-kcal_100g": 540, proteins_100g: 15, carbohydrates_100g: 41, fat_100g: 34 } } }));
    vi.stubGlobal("fetch", fetched);
    expect(await findBarcode(t.db, userId, "7290000000017")).toMatchObject({ hit: { kind: "base", food: { brand: "Elite" } } });
    expect(fetched).not.toHaveBeenCalled();
    expect(await findBarcode(t.db, userId, "7290000000024")).toMatchObject({ hit: { kind: "base", food: { nameHe: "במבה", source: "off", autoTranslated: { en: true } } } });
    await findBarcode(t.db, userId, "7290000000024");
    expect(fetched).toHaveBeenCalledTimes(1);
    // A shop's own label: another shop's product must not answer to it.
    expect(await findBarcode(t.db, userId, "2000000000008")).toMatchObject({ hit: null, lookupFailed: false });
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(await findBarcode(t.db, userId, "abc")).toBeNull();
  });

  it("says when a barcode is unknown, has no values, or could not be looked up", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    expect(await findBarcode(t.db, userId, "7290000000031")).toEqual({ barcode: "7290000000031", hit: null, draft: null, lookupFailed: false });
    vi.stubGlobal("fetch", async () => Response.json({ status: 1, product: { code: "7290000000031", product_name: "Snack", brands: "Osem, X" } }));
    expect(await findBarcode(t.db, userId, "7290000000031")).toMatchObject({ hit: null, draft: { name: "Snack", brand: "Osem" } });
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    expect(await findBarcode(t.db, userId, "7290000000031")).toMatchObject({ hit: null, lookupFailed: true });
    await createFood(t.db, userId, { name: "Mine", barcode: "7290000000031", emoji: null, unit: "unit", unitLabel: null, serving: 1, calories: 50, protein: 3, carbs: 5, fat: 2 });
    expect(await findBarcode(t.db, userId, "7290000000031")).toMatchObject({ hit: { kind: "mine", food: { name: "Mine" } } });
  });

  it("editing, duplicating and deleting a food leaves logged totals alone", async () => {
    const foodId = await createFood(t.db, userId, { name: "Toast", emoji: null, unit: "unit", unitLabel: "פרוסה", unitKind: "slice", unitWeight: 30, barcode: "7290000000048", serving: 1, calories: 75, protein: 3, carbs: 15, fat: 1 });
    await addEntry(t.db, userId, { day, meal: "breakfast", name: "Toast", emoji: null, amount: 2, unit: "unit", unitLabel: "פרוסה", unitKind: "slice", per: { calories: 75, protein: 3, carbs: 15, fat: 1 }, foodId, servingGrams: 30 });
    const before = (await getNutritionDay(t.db, userId, day, day)).totals;
    const copy = await duplicateFood(t.db, userId, foodId, "Toast copy");
    expect(await duplicateFood(t.db, other, foodId)).toBeNull();
    const foods = (await getNutritionDay(t.db, userId, day, day)).foods;
    expect(foods.find((food) => food.id === copy)).toMatchObject({ name: "Toast copy", unitWeight: 30, barcode: null });
    await updateFood(t.db, userId, foodId, { calories: 500 });
    expect((await getNutritionDay(t.db, userId, day, day)).totals).toEqual(before);
    await deleteFood(t.db, userId, foodId);
    expect((await getNutritionDay(t.db, userId, day, day)).totals).toEqual(before);
  });

  it("switches an entry between units and grams, keeping what was eaten", async () => {
    const entry = (await getNutritionDay(t.db, userId, day, day)).entries[0]!;
    expect(await updateEntry(t.db, userId, entry.id, { unit: "g" })).toBe("ok");
    expect((await getNutritionDay(t.db, userId, day, day)).entries[0]).toMatchObject({ unit: "g", amount: 60, calories: 150, logMode: "weight" });
    expect(await updateEntry(t.db, userId, entry.id, { unit: "unit", amount: 1 })).toBe("ok");
    expect((await getNutritionDay(t.db, userId, day, day)).entries[0]).toMatchObject({ unit: "unit", amount: 1, calories: 75 });
    const plain = await addEntry(t.db, userId, { day, meal: "snack", name: "Pie", emoji: null, amount: 1, unit: "unit", unitLabel: null, per: { calories: 300, protein: 3, carbs: 15, fat: 1 } });
    expect(await updateEntry(t.db, userId, plain, { unit: "g" })).toBe("unit_mismatch");
    expect(await updateEntry(t.db, other, plain, { amount: 5 })).toBe("not_found");
  });

  it("stars base foods per user", async () => {
    expect(await setFavorite(t.db, userId, id.milk!, true)).toBe(true);
    expect(await setFavorite(t.db, userId, id.milk!, true)).toBe(true);
    expect(await setFavorite(t.db, userId, "00000000-0000-4000-8000-000000000000", true)).toBe(false);
    expect((await getNutritionDay(t.db, userId, day, day)).favorites.map((food) => food.id)).toEqual([id.milk]);
    expect((await getNutritionDay(t.db, other, day, day)).favorites).toEqual([]);
    await setFavorite(t.db, userId, id.milk!, false);
    expect((await getNutritionDay(t.db, userId, day, day)).favorites).toEqual([]);
  });

  it("saves a meal, logs a portion as one entry, and keeps it after the meal is gone", async () => {
    const items = [
      { baseFoodId: id.cheddar!, servingKey: "m500", name: "x", amount: 2, unit: "unit" as const },
      { baseFoodId: id.milk!, name: "x", amount: 200, unit: "g" as const },
      { name: "Sauce", amount: 1, unit: "unit" as const, per: { calories: 44, protein: 0, carbs: 0, fat: 0 } },
    ];
    const saved = await saveMeal(t.db, userId, { name: "Lunch", emoji: null, portions: 2, items });
    if (typeof saved === "string") throw new Error(saved);
    const [meal] = await listMeals(t.db, userId);
    // 56 g and 200 g at 100 kcal per 100 g, plus the sauce; its weight is unknown, so the portion's is too.
    expect(meal).toMatchObject({ totals: { calories: 300 }, perPortion: { calories: 150 }, portionGrams: null, items: [{ servingGrams: 28, unitLabels: { en: "slice" } }, {}, {}] });
    expect(await saveMeal(t.db, other, { name: "x", emoji: null, portions: 1, items }, saved.id)).toBe("not_found");
    expect(await saveMeal(t.db, userId, { name: "x", emoji: null, portions: 1, items: [{ ...items[0]!, servingKey: "nope" }] })).toBe("unknown_serving");
    const lunchDay = "2026-06-11";
    expect(await logMeal(t.db, other, saved.id, { day: lunchDay, meal: "lunch", eatenAt: new Date(), portions: 1 })).toBe("not_found");
    expect(await logMeal(t.db, userId, saved.id, { day: lunchDay, meal: "lunch", eatenAt: new Date(), portions: 1.5 })).toBe("ok");
    expect(await deleteMeal(t.db, userId, saved.id)).toBe(true);
    const shown = await getNutritionDay(t.db, userId, lunchDay, lunchDay);
    expect(shown.totals.calories).toBe(225);
    expect(shown.entries[0]).toMatchObject({ name: "Lunch", amount: 1.5, unitKind: "serving", savedMealId: null });
    expect(await t.db.select().from(schema.nutritionMealItems).where(eq(schema.nutritionMealItems.mealId, saved.id))).toEqual([]);
  });
});
