import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildMoh, buildOff, mohCategory, sourceNumber, sourceUrl, validateManifest, type Manifest } from "./build";
import { slim } from "./fetch-off";
import { MEASURES_EN } from "./measures";

const manifest: Manifest = {
  source: "test",
  foods: [{ slug: "egg-whole-raw", code: 1, category: "protein", emoji: "🥚", nameEn: "Egg, whole, raw", nameHe: null, servings: [{ key: "medium", unit: 103, labelHe: "ביצה בינונית", labelEn: "medium egg" }, { key: "large", unit: 104, labelHe: "ביצה גדולה", labelEn: "large egg" }] }],
};
const foods = [
  { Code: 1, smlmitzrach: 31100000, shmmitzrach: "ביצה, שלמה, טרייה", english_name: "Egg, raw", food_energy: 143, protein: 12.6, carbohydrates: 0.7, total_fat: 9.5 },
  { Code: 2, smlmitzrach: 14100000, shmmitzrach: "גבינה צהובה  28%, צ'דר ", english_name: "Cheese, cheddar", food_energy: 350, protein: "", carbohydrates: 1, total_fat: 28 },
  { Code: 3, smlmitzrach: 51100000, shmmitzrach: "בלי קלוריות", english_name: "None", food_energy: "", protein: 1, carbohydrates: 1, total_fat: 1 },
  { Code: 10148, smlmitzrach: 11100000, shmmitzrach: "משקה שיבולת שועל", english_name: null, food_energy: 60, protein: 1, carbohydrates: 7, total_fat: 3.5 },
];
const units = [{ smlmida: "103", shmmida: "יחידה  בינונית" }, { smlmida: "500", shmmida: "פרוסה" }, { smlmida: "700", shmmida: "גרמים" }];
const weights = [
  { mmitzrach: "1", mida: "103", mishkal: "50" },
  { mmitzrach: "1", mida: "700", mishkal: "1" },
  { mmitzrach: "2", mida: "500", mishkal: "28" },
  { mmitzrach: "2", mida: "103", mishkal: "" },
  { mmitzrach: "99", mida: "103", mishkal: "5" },
];

describe("Ministry of Health foods", () => {
  const result = buildMoh(manifest, foods, units, weights);

  it("takes every food that has calories, listed by hand or not", () => {
    expect(result.foods.map((food) => food.slug)).toEqual(["egg-whole-raw", "moh-2", "moh-10148"]);
    expect(result.skipped).toEqual([{ code: "3", name: "בלי קלוריות", reason: "no calories in the source" }]);
  });
  it("keeps the source's numbers, and marks a missing macro instead of inventing one", () => {
    expect(result.foods[0]).toMatchObject({ curated: true, incomplete: false, calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5, sourceUrl: sourceUrl(1) });
    expect(result.foods[1]).toMatchObject({ curated: false, incomplete: true, calories: 350, protein: 0, category: "dairy", nameHe: "גבינה צהובה 28%, צ'דר", nameEn: "Cheese, cheddar", nameEnAuto: false });
  });
  it("flags an English name the source does not have as ours", () => {
    expect(result.foods[2]).toMatchObject({ nameEnAuto: true });
    expect(result.foods[2]!.nameEn).toMatch(/^Oat drink/);
  });
  it("offers every measure with a weight, the hand-picked ones first", () => {
    expect(result.foods[0]!.servings).toEqual([
      { key: "medium", labelHe: "ביצה בינונית", labelEn: "medium egg", grams: 50, sort: 0, measureCode: 103 },
      { key: "m700", labelHe: "גרמים", labelEn: "grams", grams: 1, sort: 1, measureCode: 700 },
    ]);
    expect(result.foods[1]!.servings).toEqual([{ key: "m500", labelHe: "פרוסה", labelEn: "slice", grams: 28, sort: 0, measureCode: 500 }]);
    expect(result.skippedWeights).toEqual([{ reason: "no weight", count: 1 }, { reason: "food not in the foods table", count: 1 }]);
  });
  it("is searchable without apostrophes, and by the source's own words", () => {
    expect(result.foods[1]!.searchHe).toBe("גבינה צהובה 28 צדר");
    expect(result.foods[0]!.searchText).toContain("raw");
  });
  it("reads groups, blanks and the shipped list", () => {
    expect(mohCategory(13100000, "גלידה")).toBe("sweets");
    expect(mohCategory(90000000, "FFQ-חלב")).toBe("other");
    expect(sourceNumber("")).toBeNull();
    expect(sourceNumber("0")).toBe(0);
    const shipped = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8")) as Manifest;
    expect(validateManifest(shipped)).toEqual([]);
    expect(Object.keys(MEASURES_EN)).toHaveLength(108);
  });
});

describe("Open Food Facts products", () => {
  const base = { countries_tags: ["en:israel"], lang: "he", brands: "תנובה,Tnuva", categories_tags: ["en:dairies"] };
  const per100 = { "energy-kcal_100g": 95, proteins_100g: 11, carbohydrates_100g: 1.5, fat_100g: 5 };

  it("maps old and new records, names by script, and drops what cannot be logged", () => {
    const result = buildOff(
      [
        { ...base, code: "7290000000001", product_name: "קוטג' 5%", nutriments: per100, serving_quantity: "125" },
        // The new shape; the Hebrew name sits in the English field.
        { ...base, code: "7290000000002", product_name_en: "חלב 3%", nutrition: { aggregated_set: { per: "100ml", nutrients: { "energy-kj": { value: 251.04 }, proteins: { value: 3.3 } } } } },
        { ...base, code: "7290000000001", product_name: "again", nutriments: per100 },
        { ...base, code: "7290000000003", product_name: "No energy", nutriments: { fat_100g: 1 } },
        { ...base, code: "7290000000004", product_name: "Wrong", nutriments: { ...per100, "energy-kcal_100g": 4000 } },
        { ...base, code: "7290000000005", nutriments: per100 },
        { ...base, code: "7290000000006", product_name: "Elsewhere", countries_tags: ["en:france"], nutriments: per100 },
      ],
      { "7290000000001": { en: "Cottage cheese 5%" } },
    );
    expect(result.rejected).toEqual({ bad_barcode: 0, no_name: 1, no_calories: 1, implausible: 1, not_israel: 1, duplicate_barcode: 1 });
    const [cottage, milk] = result.foods;
    expect(cottage).toMatchObject({ slug: "off-7290000000001", nameHe: "קוטג' 5%", nameEn: "Cottage cheese 5%", nameEnAuto: true, nameHeAuto: false, brand: "תנובה", sourceKey: "off", category: "dairy", servings: [{ key: "serving", grams: 125 }] });
    expect(cottage!.searchText).toContain("7290000000001");
    expect(milk).toMatchObject({ nameHe: "חלב 3%", nameEnAuto: true, incomplete: true, protein: 3.3, carbs: 0 });
    expect(milk!.calories).toBeCloseTo(60);
    expect(result.untranslated).toBe(1);
  });

  it("keeps only the fields the import reads", () => {
    expect(slim({ code: "1", images: { a: 1 }, nutriments: { fat_100g: 1, "salt_100g": 2 } })).toEqual({ code: "1", nutriments: { fat_100g: 1 } });
  });
});
