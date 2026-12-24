import { describe, expect, it } from "vitest";
import { cleanBarcode, convertAmount, foldForSearch, perInUnit, searchWords, storedAmount } from "./nutrition";

describe("amount units", () => {
  it("converts between mg, g and kg", () => {
    expect(convertAmount(1.5, "kg", "g")).toBe(1500);
    expect(convertAmount(1500, "g", "kg")).toBe(1.5);
    expect(convertAmount(250, "mg", "g")).toBe(0.25);
    expect(convertAmount(0.3, "kg", "mg")).toBe(300000);
  });
  it("converts units and weight only when one unit has a weight", () => {
    expect(convertAmount(2, "slice", "g", 30)).toBe(60);
    expect(convertAmount(0.06, "kg", "slice", 30)).toBe(2);
    expect(convertAmount(2, "unit", "g")).toBeNull();
    expect(convertAmount(2, "unit", "g", 0)).toBeNull();
    expect(convertAmount(2, "unit", "serving")).toBe(2);
  });
  it("stores mg and kg as grams and slices as units", () => {
    expect(storedAmount(1.5, "kg")).toEqual({ amount: 1500, unit: "g", unitKind: null });
    expect(storedAmount(2, "slice")).toEqual({ amount: 2, unit: "unit", unitKind: "slice" });
  });
  it("turns per-unit values into per-100 g and back", () => {
    const slice = { calories: 75, protein: 3, carbs: 15, fat: 0.9 };
    const per100 = perInUnit(slice, "unit", 30, "g")!;
    expect(per100.calories).toBeCloseTo(250);
    expect(perInUnit(per100, "g", 30, "unit")!.calories).toBeCloseTo(75);
    expect(perInUnit(slice, "unit", null, "g")).toBeNull();
    expect(perInUnit(slice, "g", 30, "ml")).toBeNull();
  });
});

describe("search folding", () => {
  it("ignores apostrophes, quotes, points and doubled letters", () => {
    expect(foldForSearch("קוטג'")).toBe(foldForSearch("קוטג"));
    expect(foldForSearch("צ׳דר")).toBe("צדר");
    expect(foldForSearch('תפו"א')).toBe("תפוא");
    expect(foldForSearch("עגבנייה")).toBe(foldForSearch("עגבניה"));
    expect(foldForSearch("Ben & Jerry’s")).toBe("ben jerrys");
  });
  it("splits a query into words", () => {
    expect(searchWords("  גבינה, צהובה 28% ")).toEqual(["גבינה", "צהובה", "28"]);
    expect(searchWords(" ' ")).toEqual([]);
  });
});

describe("barcodes", () => {
  it("keeps digits, pads UPC-A, refuses the rest", () => {
    expect(cleanBarcode("7290004131074")).toBe("7290004131074");
    expect(cleanBarcode("012345678905")).toBe("0012345678905");
    expect(cleanBarcode("12345")).toBeNull();
    expect(cleanBarcode("https://x")).toBeNull();
  });
});
