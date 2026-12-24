import { describe, expect, it } from "vitest";
import { baseOptions, chosenOption, inFoodUnit, optionsFor, presetsFor, shownAmount, startAmount, switchUnit, toLog } from "./amounts";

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
  it("join the quick choices of their unit only", () => {
    const g = chosenOption(optionsFor({ ...slice, unit: "g", unitWeight: null }), "g");
    expect(presetsFor(g, { value: "33", id: "g" })).toEqual([33, 50, 100, 150, 200]);
    expect(presetsFor(g, { value: "2", id: "slice" })).toEqual([50, 100, 150, 200]);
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
