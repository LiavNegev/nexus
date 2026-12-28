import { describe, expect, it } from "vitest";
import { baseOptions, chosenOption, inFoodUnit, keepAmount, optionsFor, quickFor, shownAmount, startAmount, stepAmount, stepsFor, switchBasis, switchUnit, toLog } from "./amounts";

const per = { calories: 200, protein: 10, carbs: 20, fat: 5 };
const slice = { unit: "unit", unitKind: "slice", unitLabel: "פרוסה", unitWeight: 30 } as const;
const bread = { servings: [{ key: "slice", labelHe: "פרוסה", labelEn: "slice", grams: 30 }, { key: "loaf", labelHe: "כיכר", labelEn: "loaf", grams: 750 }] };
const ids = (options: { id: string }[]) => options.map((option) => option.id);

describe("units on offer", () => {
  it("offers only what the food can be counted in", () => {
    expect(ids(optionsFor({ unit: "g", unitKind: null, unitLabel: null, unitWeight: null }))).toEqual(["mg", "g", "kg"]);
    expect(ids(optionsFor({ unit: "ml", unitKind: "serving", unitLabel: null, unitWeight: 200 }))).toEqual(["ml", "serving"]);
    expect(ids(optionsFor(slice))).toEqual(["slice", "mg", "g", "kg"]);
    expect(ids(optionsFor({ ...slice, unitWeight: null }))).toEqual(["slice"]);
    expect(ids(baseOptions(bread, "he"))).toEqual(["s:slice", "s:loaf", "mg", "g", "kg"]);
  });
  it("keeps the user's own unit name, and leaves slices to the translations", () => {
    expect(optionsFor({ unit: "unit", unitKind: null, unitLabel: "כוס", unitWeight: null })[0]!.label).toBe("כוס");
    expect(optionsFor(slice)[0]!.label).toBeNull();
  });
  it("falls back to the food's natural unit", () => {
    expect(chosenOption(optionsFor(slice), "ml").id).toBe("slice");
    expect(chosenOption(optionsFor({ ...slice, unit: "g", unitWeight: null }), "slice").id).toBe("g");
  });
});

describe("switching units", () => {
  const options = optionsFor(slice);
  const pick = (id: string) => chosenOption(options, id);
  it("converts weights and, with a weight, units", () => {
    expect(switchUnit("1.5", pick("kg"), pick("g"))).toBe("1500");
    expect(switchUnit("250", pick("mg"), pick("g"))).toBe("0.25");
    expect(switchUnit("2", pick("slice"), pick("g"))).toBe("60");
    expect(switchUnit("100", pick("g"), pick("slice"))).toBe("3.33");
    expect(switchUnit("1", pick("mg"), pick("kg"))).toBe("0.000001");
  });
  it("leaves the number between servings, and when it is empty", () => {
    const [one, loaf] = baseOptions(bread, "en");
    expect(switchUnit("2", one!, loaf!)).toBe("2");
    expect(switchUnit("", pick("kg"), pick("g"))).toBe("");
  });
});

describe("what gets logged", () => {
  it("gives the same totals by slice and by weight", () => {
    const options = baseOptions(bread, "en");
    const food = { per, unit: "g" as const, unitWeight: null };
    const byServing = toLog(food, "2", options[0]!)!;
    expect(byServing).toMatchObject({ amount: 2, unit: "unit", servingKey: "slice", unitKind: null, unitLabel: null, grams: 60 });
    expect(byServing.per.calories).toBeCloseTo(60);
    expect(toLog(food, "0.06", chosenOption(options, "kg"))).toMatchObject({ amount: 60, unit: "g", per, grams: 60 });
  });
  it("logs units without a weight, with values per unit", () => {
    const food = { ...slice, unitWeight: null, per };
    expect(toLog(food, "1.5", optionsFor(food)[0]!)).toMatchObject({ amount: 1.5, unit: "unit", unitKind: "slice", per, grams: null });
  });
  it("follows the weight when an entry moves to another serving", () => {
    const loaf = baseOptions(bread, "en")[1]!;
    expect(toLog({ per, unit: "unit", unitWeight: 30 }, "1", loaf)!.per.calories).toBeCloseTo(5000);
  });
  it("refuses missing and impossible numbers", () => {
    const [g] = [chosenOption(optionsFor({ ...slice, unit: "g", unitWeight: null }), "g")];
    for (const value of ["", "0", "-1", "abc", "100001"]) expect(toLog({ per, unit: "g", unitWeight: null }, value, g)).toBeNull();
  });
});

describe("usual amounts", () => {
  it("are stored in the food's own unit", () => {
    const options = optionsFor(slice);
    expect(inFoodUnit("60", chosenOption(options, "g"), "unit", 30)).toBe(2);
    expect(inFoodUnit("2", options[0]!, "unit", null)).toBe(2);
    expect(inFoodUnit("0.5", chosenOption(options, "kg"), "g", null)).toBe(500);
  });
  it("stay while the food can still be counted that way", () => {
    const serving = { ...slice, unitKind: "serving", unitWeight: null } as const;
    expect(keepAmount({ value: "150", id: "g" }, optionsFor(slice), slice)).toEqual({ value: "150", id: "g" });
    expect(keepAmount({ value: "2", id: "slice" }, optionsFor(serving), serving)).toEqual({ value: "2", id: "serving" });
    expect(keepAmount({ value: "150", id: "g" }, optionsFor(serving), serving)).toEqual({ value: "1", id: "serving" });
    expect(keepAmount(null, optionsFor(slice), { ...slice, unit: "g" })).toEqual({ value: "100", id: "g" });
  });
});

describe("the quantity picker", () => {
  const options = optionsFor(slice);
  const g = chosenOption(options, "g");
  it("steps up and down without floating point dust", () => {
    expect(stepAmount("100", 25, 1)).toBe("125");
    expect(stepAmount("100", 25, -1)).toBe("75");
    expect(stepAmount("0.1", 0.1, 1)).toBe("0.2");
    expect(stepAmount("0.3", 0.1, -1)).toBe("0.2");
    expect(stepAmount("", 50, 1)).toBe("50");
  });
  it("never goes to 0, below it, or past the limit", () => {
    for (const value of ["50", "49.5", "", "0", "abc"]) expect(stepAmount(value, 50, -1)).toBeNull();
    expect(stepAmount("1", 1, -1)).toBeNull();
    expect(stepAmount("99999", 10, 1)).toBeNull();
  });
  it("offers steps and quick amounts that suit the unit", () => {
    expect(stepsFor("g")).toMatchObject({ family: "g", steps: [10, 25, 50, 100] });
    expect(stepsFor("slice")).toMatchObject({ family: "count", steps: [0.25, 0.5, 1] });
    for (const unit of ["mg", "g", "kg", "ml", "unit"] as const) expect(stepsFor(unit).steps).toContain(stepsFor(unit).first);
    expect(quickFor(g)).toEqual([100, 150, 200]);
    expect(quickFor(options[0]!)).toEqual([0.5, 1, 2]);
  });
  it("puts the usual amount among the quick ones of its unit only", () => {
    expect(quickFor(g, { value: "33", id: "g" })).toEqual([33, 100, 150, 200]);
    expect(quickFor(g, { value: "2", id: "slice" })).toEqual([100, 150, 200]);
  });
});

describe("values per 100 g or per unit", () => {
  const per100 = { calories: 371.7, protein: 12.3, carbs: 61.1, fat: 7.7 };
  it("converts through the weight of one unit, and back to the very same numbers", () => {
    const now = { unit: "g", per: per100, unitWeight: 33 } as const;
    const unit = switchBasis(now, "unit", null);
    if (!unit || typeof unit === "string") throw new Error("not converted");
    expect(unit.calories).toBeCloseTo(122.661);
    expect(switchBasis({ unit: "unit", per: unit, unitWeight: 33 }, "g", now)).toBe(per100);
  });
  it("converts by the new weight when it was changed in between", () => {
    const back = switchBasis({ unit: "unit", per, unitWeight: 50 }, "g", { unit: "g", per: per100, unitWeight: 33 });
    expect(back).toMatchObject({ calories: 400, protein: 20 });
  });
  it("asks for a missing weight only when there is something to convert", () => {
    expect(switchBasis({ unit: "g", per, unitWeight: null }, "unit", null)).toBe("needs_weight");
    expect(switchBasis({ unit: "unit", per, unitWeight: null }, "ml", null)).toBe("needs_weight");
    expect(switchBasis({ unit: "g", per: null, unitWeight: null }, "unit", null)).toBeNull();
  });
  it("keeps the numbers between 100 g and 100 ml", () => {
    expect(switchBasis({ unit: "g", per, unitWeight: null }, "ml", null)).toBe(per);
  });
});

describe("showing amounts", () => {
  it("never shows a small amount as zero", () => {
    expect(shownAmount(0.004, "g")).toEqual({ value: "4", unit: "mg" });
    expect(shownAmount(0.0000005, "g")).toEqual({ value: "0.0005", unit: "mg" });
    expect(shownAmount(0.02, "ml")).toEqual({ value: "0.02", unit: "ml" });
    expect(shownAmount(1.25, "g")).toEqual({ value: "1.25", unit: "g" });
    expect(shownAmount(150, "g")).toEqual({ value: "150", unit: "g" });
    expect(shownAmount(1 / 3, "unit")).toEqual({ value: "0.33", unit: "unit" });
  });
  it("opens amounts under a gram in mg", () => {
    expect(startAmount(0.25, "g", optionsFor(slice))).toEqual({ value: "250", id: "mg" });
    expect(startAmount(2, "unit", optionsFor(slice))).toEqual({ value: "2", id: "slice" });
  });
});
