import { schema } from "@panel/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, connect, seedUser, signIn } from "./helpers";

/** Serving or weight logging, the shared food database, and apps built before either existed. */
const db = connect();
let client: Client;
let today = "";
let breadId = "";

beforeAll(async () => {
  const user = await seedUser(db.db, "NutritionUser");
  client = await signIn(user.email);
  const [bread] = await db.db
    .insert(schema.nutritionBaseFoods)
    .values({ slug: `api-bread-${Date.now()}`, category: "grains", nameHe: "לחם לבן", nameEn: "White bread", emoji: "🍞", calories: 250, protein: 9, carbs: 48, fat: 3, source: "test", sourceUrl: "https://example.test/bread" })
    .returning();
  breadId = bread!.id;
  await db.db.insert(schema.nutritionBaseFoodServings).values({ foodId: breadId, key: "slice", labelHe: "פרוסה", labelEn: "slice", grams: 30 });
  today = (await client.get("/api/v1/nutrition")).body.today;
});

afterAll(async () => {
  await db.pool.end();
});

describe("older apps", () => {
  it("the exact body an installed app sends still logs, and the answer keeps every old field", async () => {
    const reply = await client.post(`/api/v1/nutrition/entries?day=${today}`, {
      day: today,
      meal: "breakfast",
      name: "Egg",
      emoji: "🥚",
      amount: 2,
      unit: "unit",
      unitLabel: "egg",
      per: { calories: 72, protein: 6.3, carbs: 0.4, fat: 4.8 },
      foodId: null,
      builtinKey: "egg",
      saveFood: false,
    });
    expect(reply.status).toBe(201);
    const entry = reply.body.entries.find((item: { builtinKey: string }) => item.builtinKey === "egg");
    expect(entry).toMatchObject({ name: "Egg", amount: 2, unit: "unit", unitLabel: "egg", calories: 144, logMode: "serving", baseFoodId: null, names: null });
    expect(reply.body.totals.calories).toBe(144);
  });

  it("a free entry by weight gets the weight mode", async () => {
    const reply = await client.post(`/api/v1/nutrition/entries?day=${today}`, { day: today, meal: "lunch", name: "Soup", amount: 300, unit: "g", per: { calories: 40, protein: 2, carbs: 5, fat: 1 } });
    expect(reply.status).toBe(201);
    expect(reply.body.entries.find((item: { name: string }) => item.name === "Soup").logMode).toBe("weight");
  });
});

describe("base foods", () => {
  it("lists the shared foods with names in both languages and servings", async () => {
    const reply = await client.get("/api/v1/nutrition/base-foods");
    expect(reply.status).toBe(200);
    expect(reply.body.foods.find((food: { id: string }) => food.id === breadId)).toMatchObject({ nameHe: "לחם לבן", nameEn: "White bread", per100: { calories: 250 }, servings: [{ key: "slice", grams: 30 }] });
  });

  it("needs a session", async () => {
    expect((await new Client().get("/api/v1/nutrition/base-foods")).status).toBe(401);
  });

  it("logs by serving and by weight with the same totals; the server takes the base values", async () => {
    const before = (await client.get(`/api/v1/nutrition?day=${today}`)).body.totals.calories as number;
    const bySlices = await client.post(`/api/v1/nutrition/entries?day=${today}`, {
      day: today,
      meal: "dinner",
      name: "White bread",
      amount: 2,
      unit: "unit",
      unitLabel: "slice",
      // Wrong on purpose: the server must not trust the app's numbers for a base food.
      per: { calories: 999, protein: 0, carbs: 0, fat: 0 },
      baseFoodId: breadId,
      mode: "serving",
      servingKey: "slice",
    });
    expect(bySlices.status).toBe(201);
    const slices = bySlices.body.entries.find((item: { baseFoodId: string; logMode: string }) => item.baseFoodId === breadId && item.logMode === "serving");
    expect(slices).toMatchObject({ amount: 2, unit: "unit", servingKey: "slice", servingGrams: 30, names: { he: "לחם לבן", en: "White bread" }, unitLabels: { he: "פרוסה", en: "slice" } });
    expect(slices.calories).toBeCloseTo(150);

    const byGrams = await client.post(`/api/v1/nutrition/entries?day=${today}`, {
      day: today,
      meal: "dinner",
      name: "White bread",
      amount: 60,
      unit: "g",
      per: { calories: 250, protein: 9, carbs: 48, fat: 3 },
      baseFoodId: breadId,
      mode: "weight",
    });
    expect(byGrams.status).toBe(201);
    const grams = byGrams.body.entries.find((item: { baseFoodId: string; logMode: string }) => item.baseFoodId === breadId && item.logMode === "weight");
    expect(grams.calories).toBeCloseTo(slices.calories, 6);
    expect(byGrams.body.totals.calories).toBe(before + 300);
  });

  it("refuses a serving the food does not have and a unit that does not fit the mode", async () => {
    const base = { day: today, meal: "snack", name: "White bread", per: { calories: 75, protein: 0, carbs: 0, fat: 0 }, baseFoodId: breadId };
    expect((await client.post(`/api/v1/nutrition/entries?day=${today}`, { ...base, amount: 1, unit: "unit", mode: "serving", servingKey: "cup" })).status).toBe(400);
    expect((await client.post(`/api/v1/nutrition/entries?day=${today}`, { ...base, amount: 1, unit: "g", mode: "serving", servingKey: "slice" })).status).toBe(400);
    expect((await client.post(`/api/v1/nutrition/entries?day=${today}`, { ...base, baseFoodId: "00000000-0000-4000-8000-000000000000", amount: 50, unit: "g", mode: "weight" })).status).toBe(404);
  });
});
