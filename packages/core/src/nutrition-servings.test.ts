import { describe, expect, it } from "vitest";
import { baseFoodLog, bilingualMatchScore, defaultLogMode, localized, modeOfUnit, perBasis, scaleExact, scaleNutrients, sumNutrients, unitFitsMode, type ServingFood } from "./nutrition";

// Bread: 250 kcal per 100 g, one slice weighs 30 g.
const bread: ServingFood = {
  per100: { calories: 250, protein: 9, carbs: 48, fat: 3 },
  servings: [
    { key: "slice", labelHe: "פרוסה", labelEn: "slice", grams: 30 },
    { key: "thick", labelHe: "פרוסה עבה", labelEn: "thick slice", grams: 45 },
  ],
};
const lentils: ServingFood = { per100: { calories: 116, protein: 9, carbs: 20, fat: 0.4 }, servings: [] };

const totalsOf = (log: NonNullable<ReturnType<typeof baseFoodLog>>) => scaleExact(log.per, log.unit, log.amount);

describe("serving or weight", () => {
  it("a serving is stored as a unit whose values are the 100 g values scaled to its weight", () => {
    const log = baseFoodLog(bread, "serving", 2, "slice")!;
    expect(log).toMatchObject({ mode: "serving", unit: "unit", amount: 2, grams: 60, serving: { key: "slice", grams: 30 } });
    expect(log.per.calories).toBeCloseTo(75);
    expect(log.per.protein).toBeCloseTo(2.7);
    expect(totalsOf(log).calories).toBeCloseTo(150);
  });

  it("weight is stored in grams with the 100 g values", () => {
    const log = baseFoodLog(bread, "weight", 60)!;
    expect(log).toMatchObject({ mode: "weight", unit: "g", amount: 60, grams: 60, serving: null, per: bread.per100 });
    expect(totalsOf(log).calories).toBeCloseTo(150);
  });

  it("2 slices of 30 g and 60 g add up to the same totals", () => {
    const bySlices = totalsOf(baseFoodLog(bread, "serving", 2, "slice")!);
    const byGrams = totalsOf(baseFoodLog(bread, "weight", 60)!);
    for (const key of ["calories", "protein", "carbs", "fat"] as const) expect(bySlices[key]).toBeCloseTo(byGrams[key], 10);
    expect(sumNutrients([bySlices])).toEqual(sumNutrients([byGrams]));
  });

  it("allows decimal quantities", () => {
    const log = baseFoodLog(bread, "serving", 1.5, "thick")!;
    expect(log.grams).toBeCloseTo(67.5);
    expect(scaleNutrients(log.per, log.unit, log.amount)).toEqual({ calories: 169, protein: 6.1, carbs: 32.4, fat: 2 });
  });

  it("refuses a serving the food does not have, and zero or negative amounts", () => {
    expect(baseFoodLog(bread, "serving", 1, "cup")).toBeNull();
    expect(baseFoodLog(bread, "serving", 1, null)).toBeNull();
    expect(baseFoodLog(lentils, "serving", 1, "slice")).toBeNull();
    expect(baseFoodLog(bread, "weight", 0)).toBeNull();
    expect(baseFoodLog(bread, "serving", -1, "slice")).toBeNull();
  });

  it("a food with no servings is logged by weight", () => {
    expect(defaultLogMode(lentils)).toBe("weight");
    expect(defaultLogMode(bread)).toBe("serving");
    expect(totalsOf(baseFoodLog(lentils, "weight", 150)!).calories).toBeCloseTo(174);
  });

  it("editing a serving entry's amount scales its totals like any unit entry", () => {
    const log = baseFoodLog(bread, "serving", 2, "slice")!;
    const stored = scaleExact(log.per, log.unit, log.amount);
    // The store recovers per-unit values from the totals, then scales to the new amount.
    const three = scaleExact(perBasis(stored, "unit", 2), "unit", 3);
    expect(three.calories).toBeCloseTo(225);
  });

  it("maps old entries to a mode by their unit", () => {
    expect(modeOfUnit("unit")).toBe("serving");
    expect(modeOfUnit("g")).toBe("weight");
    expect(modeOfUnit("ml")).toBe("weight");
    expect(unitFitsMode("unit", "serving")).toBe(true);
    expect(unitFitsMode("g", "serving")).toBe(false);
    expect(unitFitsMode("ml", "weight")).toBe(true);
    expect(unitFitsMode("unit", "weight")).toBe(false);
  });
});

describe("two languages", () => {
  it("shows the app's language and falls back to the other", () => {
    expect(localized("אורז", "Rice", "he")).toBe("אורז");
    expect(localized("אורז", "Rice", "en")).toBe("Rice");
    expect(localized("אורז", "", "en")).toBe("אורז");
    expect(localized(null, "Rice", "he")).toBe("Rice");
  });

  it("search finds a food by either name, whatever the UI language", () => {
    expect(bilingualMatchScore("אורז לבן, מבושל", "Rice, white, cooked", "rice")).toBeGreaterThan(0);
    expect(bilingualMatchScore("אורז לבן, מבושל", "Rice, white, cooked", "אורז")).toBeGreaterThan(0);
    expect(bilingualMatchScore("אורז לבן, מבושל", "Rice, white, cooked", "pasta")).toBe(0);
  });
});
