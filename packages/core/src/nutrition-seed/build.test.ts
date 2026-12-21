import { describe, expect, it } from "vitest";
import { atwaterFlag, buildSeed, sourceNumber, sourceUrl, validateManifest, type Manifest } from "./build";

const manifest: Manifest = {
  source: "test",
  foods: [
    { slug: "egg-whole-raw", code: 1, category: "protein", emoji: "🥚", nameEn: "Egg, whole, raw", nameHe: null, servings: [{ key: "medium", unit: 103, labelHe: "ביצה בינונית", labelEn: "medium egg" }, { key: "large", unit: 104, labelHe: "ביצה גדולה", labelEn: "large egg" }] },
    { slug: "no-values", code: 2, category: "grains", emoji: null, nameEn: "Missing", nameHe: null, servings: [] },
    { slug: "not-there", code: 3, category: "grains", emoji: null, nameEn: "Absent", nameHe: null, servings: [] },
    { slug: "fibre-bar", code: 4, category: "grains", emoji: null, nameEn: "Odd", nameHe: "שם", servings: [] },
  ],
};
const foods = [
  { Code: 1, shmmitzrach: "ביצה, שלמה, טרייה", food_energy: 143, protein: 12.6, carbohydrates: 0.7, total_fat: 9.5 },
  { Code: 2, shmmitzrach: "משהו", food_energy: 100, protein: "", carbohydrates: 10, total_fat: 1 },
  { Code: 4, shmmitzrach: "מקור", food_energy: 300, protein: 1, carbohydrates: 10, total_fat: 1 },
];
const weights = [{ mmitzrach: "1", mida: "103", mishkal: "50" }];

describe("base food seed", () => {
  it("takes every number from the source and never fills a blank", () => {
    const result = buildSeed(manifest, foods, weights);
    expect(result.foods.map((food) => food.slug)).toEqual(["egg-whole-raw", "fibre-bar"]);
    const egg = result.foods[0]!;
    expect(egg).toMatchObject({ nameHe: "ביצה, שלמה, טרייה", nameEn: "Egg, whole, raw", calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5, sourceCode: "1" });
    expect(egg.sourceUrl).toBe(sourceUrl(1));
    expect(egg.servings).toEqual([{ key: "medium", labelHe: "ביצה בינונית", labelEn: "medium egg", grams: 50, sort: 0 }]);
    expect(result.foods[1]!.nameHe).toBe("שם");
    expect(result.skipped.map((item) => item.slug).sort()).toEqual(["no-values", "not-there"]);
    expect(result.skippedServings).toEqual([{ slug: "egg-whole-raw", key: "large", reason: "no weight for unit 104 in the source" }]);
  });

  it("flags calories more than 20% away from 4/4/9 without changing them", () => {
    const result = buildSeed(manifest, foods, weights);
    expect(result.flagged.map((item) => item.slug)).toEqual(["fibre-bar"]);
    expect(result.foods.find((food) => food.slug === "fibre-bar")!.calories).toBe(300);
    expect(atwaterFlag("x", 143, 12.6, 0.7, 9.5)).toBeNull();
  });

  it("reads blanks as missing, not zero", () => {
    expect(sourceNumber("")).toBeNull();
    expect(sourceNumber(null)).toBeNull();
    expect(sourceNumber("0")).toBe(0);
    expect(sourceNumber("12.5")).toBe(12.5);
  });

  it("links each food to its own source record", () => {
    const url = new URL(sourceUrl(1234));
    expect(url.hostname).toBe("data.gov.il");
    expect(JSON.parse(url.searchParams.get("filters")!)).toEqual({ Code: 1234 });
  });

  it("rejects a broken manifest", () => {
    expect(validateManifest(manifest)).toEqual([]);
    const broken: Manifest = { source: "x", foods: [manifest.foods[0]!, { ...manifest.foods[0]!, slug: "Bad Slug" }] };
    expect(validateManifest(broken)).toEqual(expect.arrayContaining(["bad slug: Bad Slug", "duplicate code: 1 (Bad Slug)"]));
  });
});
