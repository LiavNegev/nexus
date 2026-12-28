import { mealFacts, scaleExact } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, EntryView, FoodView, RecentFood } from "@panel/core/nutrition-store";
import { describe, expect, it } from "vitest";
import { chosenOption, toLog } from "./amounts";
import { entryAmountPatch, fromBase, fromEntry, fromMeal, fromOwn, fromRecent, fromTyped, mealLogBody } from "./loggable";
import { draftFacts, itemsOf, mealItemInputs, savedFacts } from "./meal-items";

const per = { calories: 250, protein: 8, carbs: 50, fat: 2 };
const base: BaseFoodView = {
  id: "base", slug: "bread", category: "grains", nameHe: "לחם", nameEn: "Bread", emoji: "🍞", per100: per,
  servings: [{ key: "slice", labelHe: "פרוסה", labelEn: "slice", grams: 30 }],
  sourceUrl: "https://example.org", source: "moh", brand: null, barcode: null, autoTranslated: { he: false, en: false }, incomplete: false,
};
const own: FoodView = { ...per, id: "own", name: "Bar", emoji: null, unit: "unit", unitLabel: null, serving: 1, favorite: false, altName: null, barcode: null, unitKind: "unit", unitWeight: 40 };
const recent: RecentFood = {
  ...per, name: "x", emoji: null, unit: "g", unitLabel: null, foodId: null, builtinKey: null, lastAmount: 45, count: 1, baseFoodId: null, logMode: "weight", servingKey: null,
  names: null, unitLabels: null, unitKind: null, savedMealId: null, base: null,
};
const entry: EntryView = {
  id: "e", day: "2026-01-01", meal: "lunch", eatenAt: "", foodId: null, builtinKey: null, name: "לחם", emoji: null, amount: 2, unit: "unit", unitLabel: "פרוסה", calories: 150, protein: 4.8, carbs: 30, fat: 1.2,
  logMode: "serving", baseFoodId: "base", servingKey: "slice", servingGrams: 30, names: { he: "לחם", en: "Bread" }, unitLabels: { he: "פרוסה", en: "slice" }, unitKind: null, savedMealId: null,
};

describe("recent foods", () => {
  it("open on the last amount", () => {
    expect(fromRecent({ ...recent, baseFoodId: "base", base, unit: "unit", servingKey: "slice", lastAmount: 3 }, [], "en")).toMatchObject({ name: "Bread", start: { value: "3", id: "s:slice" } });
    expect(fromRecent({ ...recent, foodId: "own", lastAmount: 80 }, [own], "en")).toMatchObject({ foodId: "own", start: { value: "80", id: "g" } });
  });
  it("keep their old values when the food is counted another way since, without a weight", () => {
    const food = fromRecent({ ...recent, foodId: "own", calories: 90 }, [{ ...own, unitWeight: null }], "en");
    expect(food).toMatchObject({ foodId: "own", unit: "g", per: { calories: 90 }, start: { value: "45", id: "g" } });
  });
  it("still log foods of the old built-in list", () => {
    expect(fromRecent({ ...recent, builtinKey: "gone" }, [], "he")).toMatchObject({ builtinKey: "gone", unit: "g" });
  });
});

describe("entries", () => {
  it("offer the food's servings, with the entry's own values", () => {
    const food = fromEntry(entry, [], base, "en");
    expect(food.options.map((option) => option.id)).toEqual(["s:slice", "mg", "g", "kg"]);
    const log = toLog(food, "60", chosenOption(food.options, "g"))!;
    expect((log.per.calories * 60) / 100).toBeCloseTo(150);
    expect(entryAmountPatch(entry, log)).toEqual({ amount: 60, unit: "g" });
  });
  it("send no unit for a plain new amount, and the serving when moving to one", () => {
    const food = fromEntry(entry, [], base, "en");
    expect(entryAmountPatch(entry, toLog(food, "3", food.options[0]!)!)).toEqual({ amount: 3 });
    expect(entryAmountPatch({ unit: "g", servingKey: null }, toLog(food, "3", food.options[0]!)!)).toEqual({ amount: 3, unit: "unit", servingKey: "slice" });
  });
  it("stay in units when no weight was known", () => {
    const food = fromEntry({ ...entry, baseFoodId: null, servingKey: null, servingGrams: null, names: null, unitLabels: null, unitKind: "slice" }, [], null, "en");
    expect(food.options.map((option) => option.id)).toEqual(["slice"]);
  });
});

describe("saved meals", () => {
  const item = { ...per, id: "i", foodId: null, baseFoodId: "base", name: "לחם", names: { he: "לחם", en: "Bread" }, emoji: null, amount: 100, unit: "g" as const, unitLabel: null, unitLabels: null, unitKind: null, servingKey: null, servingGrams: null };
  const meal: SavedMealView = {
    id: "m", name: "Toast", emoji: null, portions: 2, favorite: false, items: [item], totals: per, perPortion: { calories: 125, protein: 4, carbs: 25, fat: 1 }, portionGrams: 50, kind: "meal", instructions: null, finalWeight: null, slot: null,
    totalGrams: 100, per100: per, exactTotals: per, weightEstimated: false, itemsWithoutWeight: 0,
  };
  it("add up per portion, before and after the shared food arrives", () => {
    for (const bases of [new Map(), new Map([["base", base]])]) {
      const items = itemsOf(meal, [], bases, "en");
      expect(draftFacts(items, 2, null)).toEqual(savedFacts(meal));
      expect(mealItemInputs(items)).toMatchObject([{ baseFoodId: "base", amount: 100, unit: "g", per: null }]);
    }
  });
  it("keep the saved values of an item its food can no longer give", () => {
    const changed = { ...item, foodId: "own", baseFoodId: null, names: null };
    const items = itemsOf({ ...meal, items: [changed] }, [{ ...own, unitWeight: null }], new Map(), "en");
    expect(mealItemInputs(items)).toMatchObject([{ foodId: null, amount: 100, unit: "g", per }]);
  });
  it("cannot be sent while an amount is missing", () => {
    const items = [fromOwn(own), fromBase(base, "en")].map((food, key) => ({ key, food, amount: key === 1 ? { value: "", id: "g" } : null }));
    expect(mealItemInputs(items)).toBeNull();
    expect(draftFacts(items, 1, null)).toMatchObject({ totals: { calories: 250 }, partsWithoutWeight: 0 });
  });
  it("work out per 100 g from the final weight, and say when it cannot be known", () => {
    const egg = fromTyped("Egg", null, { unit: "unit", unitKind: "unit", unitLabel: null, unitWeight: null }, { calories: 70, protein: 6, carbs: 0, fat: 5 }, { value: "2", id: "unit" });
    const items = [{ key: 0, food: egg, amount: null, typed: true }];
    expect(draftFacts(items, 1, null)).toMatchObject({ per100: null, partsWithoutWeight: 1 });
    expect(draftFacts(items, 1, 140).per100).toMatchObject({ calories: 100 });
    expect(mealItemInputs(items)).toMatchObject([{ amount: 2, unit: "unit", per: { calories: 70 } }]);
  });
  it("send a hand-typed unit with a known weight by weight, so the meal can be weighed", () => {
    const ball = fromTyped("Ball", null, { unit: "unit", unitKind: "unit", unitLabel: null, unitWeight: 25 }, { calories: 50, protein: 2, carbs: 5, fat: 2 }, { value: "4", id: "unit" });
    const [sent] = mealItemInputs([{ key: 0, food: ball, amount: null, typed: true }])!;
    expect(sent).toMatchObject({ amount: 100, unit: "g", unitKind: null, per: { calories: 200, protein: 8 } });
    expect(mealItemInputs([{ key: 0, food: ball, amount: null }])).toMatchObject([{ amount: 4, unit: "unit" }]);
  });

  describe("as one food", () => {
    const facts = mealFacts([{ calories: 1100, protein: 40, carbs: 150, fat: 30, grams: null }], 3, 700);
    const recipe: SavedMealView = { ...meal, id: "r", kind: "recipe", portions: 3, finalWeight: 700, exactTotals: facts.totals, per100: facts.per100, totalGrams: 700, portionGrams: facts.portionGrams };
    const food = fromMeal(recipe);
    const log = (value: string, id: string) => toLog(food, value, chosenOption(food.options, id))!;
    const calories = (value: string, id: string) => {
      const result = log(value, id);
      return scaleExact(result.per, result.unit, result.amount).calories;
    };
    it("is counted in servings or weighed, with the same totals", () => {
      expect(food.options.map((option) => option.id)).toEqual(["serving", "g", "kg"]);
      expect(food.start).toEqual({ value: "1", id: "serving" });
      expect(calories("3", "serving")).toBeCloseTo(1100);
      expect(calories("700", "g")).toBeCloseTo(1100);
      expect(calories("0.35", "kg")).toBeCloseTo(550);
    });
    it("is sent as grams or as portions", () => {
      expect(mealLogBody(log("0.35", "kg"))).toEqual({ grams: 350 });
      expect(mealLogBody(log("1.5", "serving"))).toEqual({ portions: 1.5 });
    });
    it("only in servings while its weight is not known", () => {
      expect(fromMeal({ ...recipe, portionGrams: null, per100: null }).options.map((option) => option.id)).toEqual(["serving"]);
    });
    it("opens from the recent list on the last amount, with its values of today", () => {
      const last = { ...recent, savedMealId: "r", lastAmount: 250, calories: 1 };
      expect(fromRecent(last, [], "en", [recipe])).toMatchObject({ meal: recipe, start: { value: "250", id: "g" }, per: food.per });
      expect(fromRecent(last, [], "en", [])).toMatchObject({ meal: null, per: { calories: 1 } });
    });
    it("an entry by weight can be switched to servings", () => {
      const logged = fromEntry({ ...entry, baseFoodId: null, servingKey: null, names: null, unitLabels: null, unitLabel: null, unit: "g", amount: 350, servingGrams: 233.33, savedMealId: "r" }, [], null, "en");
      expect(logged.options.map((option) => option.id)).toContain("serving");
    });
  });
});
