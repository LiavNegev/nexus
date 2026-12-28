import { describe, expect, it } from "vitest";
import { mealFacts, mealForHour, perInUnit, plausibleWeighed } from "./nutrition";

const rice = { calories: 360, protein: 7, carbs: 80, fat: 1, grams: 100 };
const oil = { calories: 88.4, protein: 0, carbs: 0, fat: 10, grams: 10 };
const water = { calories: 0, protein: 0, carbs: 0, fat: 0, grams: 200 };

describe("mealFacts", () => {
  it("uses the cooked weight for per 100 g and the servings for one serving", () => {
    const facts = mealFacts([rice, oil, water], 2, 280);
    expect(facts.totals.calories).toBeCloseTo(448.4);
    expect(facts.perPortion.calories).toBeCloseTo(224.2);
    expect(facts.per100!.calories).toBeCloseTo(160.142857);
    expect(facts.per100!.fat).toBeCloseTo((11 / 280) * 100);
    expect(facts).toMatchObject({ totalGrams: 280, portionGrams: 140, weightFromParts: false, partsWithoutWeight: 0 });
  });
  it("without a cooked weight the ingredients' sum stands in", () => {
    const facts = mealFacts([rice, oil, water], 1);
    expect(facts).toMatchObject({ totalGrams: 310, weightFromParts: true });
    expect(facts.per100!.calories).toBeCloseTo(144.645, 2);
  });
  it("grams and portions of the same amount agree", () => {
    const facts = mealFacts([rice, oil], 4, 200);
    expect((facts.per100!.calories * facts.portionGrams!) / 100).toBeCloseTo(facts.perPortion.calories);
  });
  it("an ingredient without a weight leaves per 100 g unknown, unless the whole was weighed", () => {
    const egg = { calories: 72, protein: 6, carbs: 0, fat: 5, grams: null };
    expect(mealFacts([rice, egg], 1)).toMatchObject({ per100: null, totalGrams: null, portionGrams: null, partsWithoutWeight: 1 });
    expect(mealFacts([rice, egg], 1, 150).per100!.calories).toBeCloseTo(288);
  });
  it("no ingredients is nothing, not a division by zero", () => {
    expect(mealFacts([], 0)).toMatchObject({ totals: { calories: 0 }, perPortion: { calories: 0 }, per100: null });
  });
});

describe("per 100 g and per unit", () => {
  it("converts through the unit weight and back", () => {
    const per100 = { calories: 250, protein: 9, carbs: 48, fat: 3 };
    const slice = perInUnit(per100, "g", 30, "unit")!;
    expect(slice.calories).toBeCloseTo(75);
    expect(slice.fat).toBeCloseTo(0.9);
    const back = perInUnit(slice, "unit", 30, "g")!;
    expect(back.calories).toBeCloseTo(250);
    expect(back.carbs).toBeCloseTo(48);
  });
  it("cannot convert without the weight", () => {
    expect(perInUnit({ calories: 1, protein: 0, carbs: 0, fat: 0 }, "g", null, "unit")).toBeNull();
  });
});

it("a final weight below the food in it is not plausible", () => {
  expect(plausibleWeighed(mealFacts([rice], 1, 50).per100!)).toBe(false);
  expect(plausibleWeighed(mealFacts([rice], 1, 250).per100!)).toBe(true);
});

it("offers the meal closest to the time", () => {
  expect([3, 4, 10, 11, 15, 16, 18, 22, 23].map(mealForHour)).toEqual(["snack", "breakfast", "breakfast", "lunch", "lunch", "snack", "dinner", "dinner", "snack"]);
});
