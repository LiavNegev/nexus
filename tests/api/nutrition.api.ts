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
    .values({ slug: `api-bread-${Date.now()}`, curated: true, category: "grains", nameHe: "לחם לבן", nameEn: "White bread", emoji: "🍞", calories: 250, protein: 9, carbs: 48, fat: 3, source: "test", sourceUrl: "https://example.test/bread" })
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

describe("a saved food whose unit changed after it was logged", () => {
  /** What the web and the app send for a row of the recent list. */
  const again = (food: Record<string, unknown>, amount: number) => ({
    day: today,
    meal: "breakfast",
    name: food.name,
    emoji: food.emoji,
    amount,
    unit: food.unit,
    unitLabel: food.unitLabel,
    per: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
    foodId: food.foodId ?? food.id,
    builtinKey: null,
    saveFood: false,
  });

  it("still logs from the recent list, with the values shown there", async () => {
    // Logged by weight and saved, then the saved food is edited to be counted in scoops.
    const first = await client.post(`/api/v1/nutrition/entries?day=${today}`, {
      day: today, meal: "breakfast", name: "Protein scoop", emoji: null, amount: 33, unit: "g", unitLabel: null,
      per: { calories: 386, protein: 79, carbs: 5.4, fat: 5.7 }, foodId: null, builtinKey: null, saveFood: true,
    });
    expect(first.status).toBe(201);
    const saved = first.body.foods.find((item: { name: string }) => item.name === "Protein scoop");
    const edited = await client.patch(`/api/v1/nutrition/foods/${saved.id}?day=${today}`, {
      name: "Protein scoop", emoji: null, unit: "unit", unitLabel: "scoop", serving: 1, calories: 127, protein: 26, carbs: 1.8, fat: 1.9, favorite: false,
    });
    expect(edited.status).toBe(200);

    const recent = edited.body.recent.find((item: { foodId: string }) => item.foodId === saved.id);
    expect(recent).toMatchObject({ unit: "g", lastAmount: 33 });
    const byWeight = await client.post(`/api/v1/nutrition/entries?day=${today}`, again(recent, 66));
    expect(byWeight.status).toBe(201);
    const entry = byWeight.body.entries.find((item: { foodId: string; amount: number }) => item.foodId === saved.id && item.amount === 66);
    expect(entry).toMatchObject({ unit: "g", logMode: "weight" });
    expect(entry.calories).toBeCloseTo(254.76, 1);

    // In its own unit the server keeps using the saved food's values, not the sent ones.
    const food = edited.body.foods.find((item: { id: string }) => item.id === saved.id);
    const byScoop = await client.post(`/api/v1/nutrition/entries?day=${today}`, { ...again(food, 2), per: { calories: 1, protein: 0, carbs: 0, fat: 0 } });
    expect(byScoop.status).toBe(201);
    const scoops = byScoop.body.entries.find((item: { foodId: string; unit: string }) => item.foodId === saved.id && item.unit === "unit");
    expect(scoops).toMatchObject({ amount: 2, unitLabel: "scoop", logMode: "serving", calories: 254 });
  });

  it("someone else's food stays unknown, and values that make no sense stay refused", async () => {
    const other = await signIn((await seedUser(db.db, "NutritionOther")).email);
    const mine = (await client.get(`/api/v1/nutrition?day=${today}`)).body.foods.find((item: { name: string }) => item.name === "Protein scoop");
    const body = { ...again(mine, 33), unit: "g", unitLabel: null, per: { calories: 386, protein: 79, carbs: 5.4, fat: 5.7 } };
    expect((await other.post(`/api/v1/nutrition/entries?day=${today}`, body)).status).toBe(404);
    expect((await client.post(`/api/v1/nutrition/entries?day=${today}`, { ...body, per: { ...body.per, calories: 5000 } })).status).toBe(400);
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

describe("the full food database (ADR-027)", () => {
  const url = (path: string) => `/api/v1/nutrition${path}${path.includes("?") ? "&" : "?"}day=${today}`;
  const stamp = Date.now();
  let cheeseId = "";

  beforeAll(async () => {
    const [cheese] = await db.db
      .insert(schema.nutritionBaseFoods)
      .values({
        slug: `off-api-${stamp}`, category: "dairy", nameHe: `קוטג' בדיקה${stamp}`, nameEn: `Cottage test${stamp}`, calories: 95, protein: 11, carbs: 1.5, fat: 5, source: "test", sourceUrl: "https://example.test/c",
        sourceKey: "off", barcode: "7290000999999", searchHe: `קוטג בדיקה${stamp}`, searchEn: `cottage test${stamp}`, searchText: `קוטג בדיקה${stamp} cottage test${stamp} 7290000999999`,
      })
      .returning();
    cheeseId = cheese!.id;
  });

  it("search answers in both languages, in pages, and only when signed in", async () => {
    for (const q of [`קוטג' בדיקה${stamp}`, `test${stamp} cottage`]) {
      const reply = await client.get(`/api/v1/nutrition/search?q=${encodeURIComponent(q)}`);
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ total: 1, offset: 0, nextOffset: null, items: [{ kind: "base", food: { id: cheeseId, source: "off" } }] });
    }
    expect((await client.get("/api/v1/nutrition/search?q=a&limit=500")).status).toBe(400);
    expect((await new Client().get("/api/v1/nutrition/search?q=a")).status).toBe(401);
  });

  it("older apps still get only the hand-picked list", async () => {
    const reply = await client.get("/api/v1/nutrition/base-foods");
    expect(reply.body.foods.some((food: { id: string }) => food.id === cheeseId)).toBe(false);
    expect((await client.get(`/api/v1/nutrition/base-foods/${cheeseId}`)).body).toMatchObject({ id: cheeseId, barcode: "7290000999999" });
  });

  it("a known barcode answers from here; nonsense is refused", async () => {
    expect((await client.get("/api/v1/nutrition/barcode/7290000999999")).body).toMatchObject({ hit: { kind: "base", food: { id: cheeseId } } });
    expect((await client.get("/api/v1/nutrition/barcode/hello")).status).toBe(400);
  });

  it("a food counted in slices saves without a weight, and converts once it has one", async () => {
    const food = { name: "Rye", emoji: "🍞", unit: "unit", unitKind: "slice", serving: 1, calories: 80, protein: 3, carbs: 15, fat: 1 };
    const created = await client.post(url("/foods"), food);
    expect(created.status).toBe(201);
    const saved = created.body.foods.find((item: { name: string }) => item.name === "Rye");
    expect(saved).toMatchObject({ unitKind: "slice", unitWeight: null, unitLabel: "פרוסה" });
    const entry = { day: today, meal: "snack", name: "Rye", foodId: saved.id, per: { calories: 80, protein: 3, carbs: 15, fat: 1 } };
    const bySlice = await client.post(url("/entries"), { ...entry, amount: 2, unit: "unit" });
    expect(bySlice.body.entries.find((item: { foodId: string }) => item.foodId === saved.id)).toMatchObject({ calories: 160, unitKind: "slice" });

    const weighed = await client.patch(url(`/foods/${saved.id}`), { unitWeight: 40 });
    expect(weighed.body.foods.find((item: { id: string }) => item.id === saved.id)).toMatchObject({ unitWeight: 40, unitKind: "slice", unitLabel: "פרוסה", emoji: "🍞", calories: 80 });
    const byGram = await client.post(url("/entries"), { ...entry, amount: 100, unit: "g" });
    const grams = byGram.body.entries.find((item: { foodId: string; unit: string }) => item.foodId === saved.id && item.unit === "g");
    expect(grams.calories).toBeCloseTo(200);
    const switched = await client.patch(url(`/entries/${grams.id}`), { unit: "unit" });
    expect(switched.body.entries.find((item: { id: string }) => item.id === grams.id)).toMatchObject({ unit: "unit", amount: 2.5, unitKind: "slice", unitLabel: "פרוסה" });

    // An older app edits it without sending the new fields: they stay.
    const old = await client.patch(url(`/foods/${saved.id}`), { name: "Rye", emoji: null, unit: "unit", unitLabel: "פרוסה", serving: 1, calories: 90, protein: 3, carbs: 15, fat: 1, favorite: false });
    expect(old.body.foods.find((item: { id: string }) => item.id === saved.id)).toMatchObject({ calories: 90, unitWeight: 40, unitKind: "slice" });

    const copied = await client.post(url(`/foods/${saved.id}/duplicate`), { name: "Rye copy" });
    expect(copied.status).toBe(201);
    expect(copied.body.foods.filter((item: { name: string }) => item.name.startsWith("Rye"))).toHaveLength(2);
  });

  it("stars a base food", async () => {
    expect((await client.put(url(`/favorites/${cheeseId}`), {})).body.favorites).toMatchObject([{ id: cheeseId }]);
    expect((await client.delete(url(`/favorites/${cheeseId}`))).body.favorites).toEqual([]);
  });

  it("saves a meal, logs it in one request, and keeps meals private", async () => {
    const body = { name: "Breakfast plate", portions: 2, items: [{ baseFoodId: cheeseId, name: "Cottage", amount: 200, unit: "g" }, { baseFoodId: breadId, servingKey: "slice", name: "Bread", amount: 2, unit: "unit" }] };
    const created = await client.post("/api/v1/nutrition/meals", body);
    expect(created.status).toBe(201);
    expect(created.body.meals[0]).toMatchObject({ totals: { calories: 340 }, perPortion: { calories: 170 }, portionGrams: 130 });
    const logged = await client.post(`/api/v1/nutrition/meals/${created.body.id}/log`, { day: today, meal: "breakfast" });
    expect(logged.status).toBe(201);
    expect(logged.body.entries.find((item: { savedMealId: string }) => item.savedMealId === created.body.id)).toMatchObject({ calories: 170, amount: 1, unitKind: "serving" });
    const other = await signIn((await seedUser(db.db, "NutritionMeals")).email);
    expect((await other.get("/api/v1/nutrition/meals")).body.meals).toEqual([]);
    expect((await other.put(`/api/v1/nutrition/meals/${created.body.id}`, body)).status).toBe(404);
    expect((await other.delete(`/api/v1/nutrition/meals/${created.body.id}`)).status).toBe(404);
    expect((await client.patch(`/api/v1/nutrition/meals/${created.body.id}`, { favorite: true })).body.meals[0].favorite).toBe(true);
    expect((await client.delete(`/api/v1/nutrition/meals/${created.body.id}`)).body.meals).toEqual([]);
  });
});

describe("recipes and meals as one food (ADR-029)", () => {
  const stamp = Date.now();
  const meals = "/api/v1/nutrition/meals";
  const rice = { name: "Rice", amount: 300, unit: "g", per: { calories: 360, protein: 7, carbs: 80, fat: 1 } };
  const egg = { name: "Egg", amount: 2, unit: "unit", per: { calories: 72, protein: 6, carbs: 0, fat: 5 } };
  const recipe = { name: `Festive rice${stamp}`, kind: "recipe", portions: 4, instructions: "Boil.\nRest.", finalWeight: 800, items: [rice, egg] };
  const total = 300 * 3.6 + 144;
  const find = (reply: { body: { meals: { id: string }[] } }, id: string) => reply.body.meals.find((meal) => meal.id === id);
  const lastOf = (reply: { body: { entries: { savedMealId: string; unit: string }[] } }, id: string, unit: string) => reply.body.entries.find((entry) => entry.savedMealId === id && entry.unit === unit);
  let id = "";

  it("creates a recipe with typed ingredients, and works out its values", async () => {
    const created = await client.post(meals, recipe);
    expect(created.status).toBe(201);
    id = created.body.id;
    const saved = find(created, id) as unknown as { per100: { calories: number } };
    expect(saved).toMatchObject({ kind: "recipe", instructions: "Boil.\nRest.", finalWeight: 800, slot: null, totalGrams: 800, portionGrams: 200, weightEstimated: false, itemsWithoutWeight: 1 });
    expect(saved.per100.calories).toBeCloseTo(total / 8);
  });

  it("logs it by grams and by servings alike", async () => {
    const grams = await client.post(`${meals}/${id}/log`, { day: today, meal: "lunch", grams: 200 });
    expect(grams.status).toBe(201);
    const weighed = lastOf(grams, id, "g") as unknown as { calories: number };
    expect(weighed).toMatchObject({ amount: 200, servingGrams: 200, meal: "lunch" });
    expect(weighed.calories).toBeCloseTo(total / 4, 3);
    const portion = await client.post(`${meals}/${id}/log`, { day: today, meal: "dinner", portions: 2 });
    expect((lastOf(portion, id, "unit") as unknown as { calories: number }).calories).toBeCloseTo(total / 2, 3);
  });

  it("is a search hit only with include=meals", async () => {
    const q = `/api/v1/nutrition/search?q=${encodeURIComponent(`rice${stamp}`)}`;
    expect((await client.get(q)).body).toMatchObject({ total: 0, items: [] });
    expect((await client.get(`${q}&include=meals`)).body).toMatchObject({ total: 1, items: [{ kind: "meal", food: { id, kind: "recipe" } }] });
    expect((await client.get(`${q}&include=recipes`)).status).toBe(400);
  });

  it("refuses a final weight that cannot be right and keeps the recipe as it was", async () => {
    const refused = await client.put(`${meals}/${id}`, { ...recipe, finalWeight: 80 });
    expect(refused).toMatchObject({ status: 400, body: { error: "implausible_weight" } });
    expect(find(await client.get(meals), id)).toMatchObject({ finalWeight: 800 });
  });

  it("replaces it; without a final weight grams cannot be logged while an ingredient has no weight", async () => {
    const replaced = await client.put(`${meals}/${id}`, { ...recipe, name: "Rice and eggs", instructions: null, finalWeight: null });
    expect(replaced.status).toBe(200);
    expect(find(replaced, id)).toMatchObject({ name: "Rice and eggs", instructions: null, finalWeight: null, per100: null, itemsWithoutWeight: 1 });
    expect(await client.post(`${meals}/${id}/log`, { day: today, meal: "snack", grams: 100 })).toMatchObject({ status: 400, body: { error: "unknown_weight" } });
    expect((await client.post(`${meals}/${id}/log`, { day: today, meal: "snack", portions: 1 })).status).toBe(201);
    const estimated = await client.put(`${meals}/${id}`, { ...recipe, finalWeight: null, items: [rice] });
    expect(find(estimated, id)).toMatchObject({ totalGrams: 300, weightEstimated: true });
  });

  it("a meal keeps the slot it was made for, and an app that does not send it does not clear it", async () => {
    const body = { name: "Toast plate", items: [rice] };
    const created = await client.post(meals, { ...body, slot: "breakfast" });
    expect(find(created, created.body.id)).toMatchObject({ kind: "meal", slot: "breakfast", weightEstimated: false, totalGrams: 300 });
    expect(find(await client.put(`${meals}/${created.body.id}`, body), created.body.id)).toMatchObject({ slot: "breakfast" });
  });

  it("a one-time entry goes to the log only", async () => {
    const reply = await client.post(`/api/v1/nutrition/entries?day=${today}`, { day: today, meal: "snack", name: `Cake${stamp}`, amount: 1, unit: "unit", per: { calories: 420, protein: 0, carbs: 0, fat: 0 } });
    expect(reply.status).toBe(201);
    expect(reply.body.entries.find((entry: { name: string }) => entry.name === `Cake${stamp}`)).toMatchObject({ calories: 420, protein: 0, foodId: null });
    expect(reply.body.foods.some((food: { name: string }) => food.name === `Cake${stamp}`)).toBe(false);
  });
});
