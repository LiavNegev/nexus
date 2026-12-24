import type { BaseFoodCategory, BaseFoodSource } from "@panel/db/schema";
import { foldForSearch } from "../nutrition";
import { OFF_SERVING, offRow, searchColumns } from "../nutrition-search";
import { offFood, type OffFood, type OffProduct, type OffRejection } from "../openfoodfacts";
import { guessItemEmoji } from "../shopping-emoji";
import { FOODS_EN, MEASURES_EN } from "./measures";

// Pure part of the food import: turns the source tables into rows. Every number comes from a
// source: nothing is filled in, rounded or corrected here. A food without calories is skipped;
// one that has calories but lacks a macro is kept with 0 and marked `incomplete`.

export const SOURCE_NAME = "Israel Ministry of Health national nutrition database (data.gov.il, dataset nutrition-database)";
export const DATASTORE_URL = "https://data.gov.il/api/3/action/datastore_search";
/** The three tables of the dataset (CKAN resource ids). */
export const RESOURCES = {
  foods: "c3cb0630-0650-46c1-a068-82d575c094b2",
  units: "98fb46fe-e8de-4067-94d2-b0a8ea4269da",
  weights: "755d28c0-75f7-40e1-9c8c-ecdd106f9b2d",
} as const;

/** Columns each table must have; the import stops when the source changed its shape. */
export const REQUIRED_COLUMNS: Readonly<Record<keyof typeof RESOURCES, readonly string[]>> = {
  foods: ["Code", "smlmitzrach", "shmmitzrach", "english_name", "food_energy", "protein", "carbohydrates", "total_fat"],
  units: ["smlmida", "shmmida"],
  weights: ["mmitzrach", "mida", "mishkal"],
};

export const CATEGORIES: readonly BaseFoodCategory[] = ["grains", "protein", "dairy", "legumes", "vegetables", "fruits", "fats-nuts", "dishes", "sweets", "drinks", "other"];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface ManifestServing {
  key: string;
  /** The source's unit code (e.g. 103 = medium unit, 200 = cup, 300 = tablespoon). */
  unit: number;
  labelHe: string;
  labelEn: string;
}

/** A hand-picked common food: a nicer name, emoji and serving labels for one food of the source. */
export interface ManifestFood {
  slug: string;
  /** The source's food code (`Code`). */
  code: number;
  category: BaseFoodCategory;
  emoji: string | null;
  nameEn: string;
  /** Null = the source's Hebrew name as it is. */
  nameHe: string | null;
  servings: ManifestServing[];
}

export interface Manifest {
  source: string;
  foods: ManifestFood[];
}

/** One food row of the source; values per 100 g. Missing values come as null or "". */
export interface SourceFood {
  Code: number | string;
  /** The food's place in the source's own classification; its first digits are the food group. */
  smlmitzrach?: number | string | null;
  shmmitzrach: string | null;
  english_name?: string | null;
  food_energy: number | string | null;
  protein: number | string | null;
  carbohydrates: number | string | null;
  total_fat: number | string | null;
}

export interface SourceUnit {
  smlmida: number | string;
  shmmida: string | null;
}

export interface SourceWeight {
  mmitzrach: number | string;
  mida: number | string;
  mishkal: number | string | null;
}

export interface SeedServing {
  key: string;
  labelHe: string;
  labelEn: string;
  grams: number;
  sort: number;
  measureCode: number | null;
}

export interface SeedFood {
  slug: string;
  category: BaseFoodCategory;
  nameHe: string;
  nameEn: string;
  emoji: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  source: string;
  sourceUrl: string;
  sourceCode: string;
  sourceKey: BaseFoodSource;
  brand: string | null;
  barcode: string | null;
  nameHeAuto: boolean;
  nameEnAuto: boolean;
  incomplete: boolean;
  curated: boolean;
  searchHe: string;
  searchEn: string;
  searchText: string;
  servings: SeedServing[];
}

export interface SeedMeasure {
  code: number;
  nameHe: string;
  nameEn: string;
}

export interface MohResult {
  foods: SeedFood[];
  measures: SeedMeasure[];
  skipped: { code: string; name: string; reason: string }[];
  skippedWeights: { reason: string; count: number }[];
}

/** A number from the source, or null when it is missing (never 0 for a blank). */
export function sourceNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A link that answers with exactly this item of the source, so every value can be checked. */
export function sourceUrl(code: number | string): string {
  const params = new URLSearchParams({ resource_id: RESOURCES.foods, filters: JSON.stringify({ Code: Number(code) }) });
  return `${DATASTORE_URL}?${params.toString()}`;
}

/** Problems that make the manifest itself wrong (not the data): any one stops the import. */
export function validateManifest(manifest: Manifest): string[] {
  const problems: string[] = [];
  const slugs = new Set<string>();
  const codes = new Set<number>();
  for (const food of manifest.foods) {
    if (!SLUG.test(food.slug) || food.slug.length > 60) problems.push(`bad slug: ${food.slug}`);
    if (slugs.has(food.slug)) problems.push(`duplicate slug: ${food.slug}`);
    slugs.add(food.slug);
    if (codes.has(food.code)) problems.push(`duplicate code: ${food.code} (${food.slug})`);
    codes.add(food.code);
    if (!CATEGORIES.includes(food.category)) problems.push(`bad category: ${food.slug}`);
    if (!food.nameEn.trim() || food.nameEn.length > 80) problems.push(`bad English name: ${food.slug}`);
    if (food.nameHe !== null && (!food.nameHe.trim() || food.nameHe.length > 80)) problems.push(`bad Hebrew name: ${food.slug}`);
    const keys = new Set<string>();
    for (const serving of food.servings) {
      if (!SLUG.test(serving.key) || keys.has(serving.key) || /^m\d+$/.test(serving.key)) problems.push(`bad serving key: ${food.slug}/${serving.key}`);
      keys.add(serving.key);
      if (!serving.labelHe.trim() || !serving.labelEn.trim() || serving.labelHe.length > 30 || serving.labelEn.length > 30) {
        problems.push(`bad serving label: ${food.slug}/${serving.key}`);
      }
    }
  }
  return problems;
}

/** The source's food groups (first two digits, then the first) as our categories. */
const GROUPS: Readonly<Record<string, BaseFoodCategory>> = {
  "13": "sweets", "27": "dishes", "28": "dishes", "42": "fats-nuts", "43": "fats-nuts", "53": "sweets", "58": "dishes", "64": "drinks", "77": "dishes", "91": "sweets", "95": "other",
  "1": "dairy", "2": "protein", "3": "protein", "4": "legumes", "5": "grains", "6": "fruits", "7": "vegetables", "8": "fats-nuts", "9": "drinks",
};

export function mohCategory(group: number | string | null | undefined, name: string): BaseFoodCategory {
  if (/^FFQ/i.test(name)) return "other";
  const code = String(group ?? "");
  return GROUPS[code.slice(0, 2)] ?? GROUPS[code.slice(0, 1)] ?? "other";
}

const tidy = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").replace(/ ,/g, ",").trim();

/** Every food of the Ministry of Health tables; the manifest only improves the ones it lists. */
export function buildMoh(manifest: Manifest, sourceFoods: readonly SourceFood[], units: readonly SourceUnit[], weights: readonly SourceWeight[]): MohResult {
  const picked = new Map(manifest.foods.map((food) => [String(food.code), food]));
  const measures: SeedMeasure[] = units.map((unit) => {
    const code = Number(unit.smlmida);
    const nameHe = tidy(unit.shmmida);
    return { code, nameHe, nameEn: MEASURES_EN[code] ?? nameHe };
  });
  const measureByCode = new Map(measures.map((measure) => [measure.code, measure]));

  const result: MohResult = { foods: [], measures, skipped: [], skippedWeights: [] };
  const dropped = new Map<string, number>();
  const drop = (reason: string) => dropped.set(reason, (dropped.get(reason) ?? 0) + 1);
  const known = new Set(sourceFoods.map((food) => String(food.Code)));
  const byFood = new Map<string, Map<number, number>>();
  for (const row of weights) {
    const code = String(row.mmitzrach);
    const unit = Number(row.mida);
    const grams = sourceNumber(row.mishkal);
    const list = byFood.get(code) ?? new Map<number, number>();
    if (!known.has(code)) drop("food not in the foods table");
    else if (!measureByCode.has(unit)) drop("measure not in the measures table");
    else if (!grams) drop("no weight");
    else {
      if (list.has(unit)) drop("same food and measure twice (last kept)");
      list.set(unit, grams);
      byFood.set(code, list);
    }
  }

  for (const source of sourceFoods) {
    const code = String(source.Code);
    const pick = picked.get(code);
    const nameHe = pick?.nameHe?.trim() || tidy(source.shmmitzrach);
    const calories = sourceNumber(source.food_energy);
    if (!nameHe || calories === null) {
      result.skipped.push({ code, name: nameHe, reason: nameHe ? "no calories in the source" : "no name" });
      continue;
    }
    const given = pick?.nameEn.trim() || tidy(source.english_name);
    const nameEn = given || FOODS_EN[code] || nameHe;
    const protein = sourceNumber(source.protein);
    const carbs = sourceNumber(source.carbohydrates);
    const fat = sourceNumber(source.total_fat);

    const rest = new Map(byFood.get(code));
    const servings: SeedServing[] = [];
    for (const serving of pick?.servings ?? []) {
      const grams = rest.get(serving.unit);
      if (!grams) continue;
      rest.delete(serving.unit);
      servings.push({ key: serving.key, labelHe: serving.labelHe.trim(), labelEn: serving.labelEn.trim(), grams, sort: servings.length, measureCode: serving.unit });
    }
    for (const [unit, grams] of [...rest].sort((a, b) => a[0] - b[0])) {
      const measure = measureByCode.get(unit)!;
      servings.push({ key: `m${unit}`, labelHe: measure.nameHe, labelEn: measure.nameEn, grams, sort: servings.length, measureCode: unit });
    }
    result.foods.push({
      slug: pick?.slug ?? `moh-${code}`,
      category: pick?.category ?? mohCategory(source.smlmitzrach, nameHe),
      nameHe,
      nameEn,
      emoji: pick ? pick.emoji : (guessItemEmoji(nameHe) ?? guessItemEmoji(nameEn)),
      calories,
      protein: protein ?? 0,
      carbs: carbs ?? 0,
      fat: fat ?? 0,
      source: SOURCE_NAME,
      sourceUrl: sourceUrl(code),
      sourceCode: code,
      sourceKey: "moh",
      brand: null,
      barcode: null,
      nameHeAuto: false,
      nameEnAuto: !tidy(source.english_name),
      incomplete: protein === null || carbs === null || fat === null,
      curated: pick !== undefined,
      // The source's own names stay searchable beside a hand-written one.
      ...withSourceNames({ nameHe, nameEn }, tidy(source.shmmitzrach), tidy(source.english_name)),
      servings,
    });
  }
  result.skippedWeights = [...dropped].map(([reason, count]) => ({ reason, count }));
  return result;
}

function withSourceNames(names: { nameHe: string; nameEn: string }, ...extra: string[]) {
  const columns = searchColumns({ ...names, brand: null, barcode: null });
  const words = new Set(columns.searchText.split(" "));
  const more = extra.flatMap((name) => foldForSearch(name).split(" ")).filter((word) => word && !words.has(word));
  return { ...columns, searchText: [columns.searchText, ...new Set(more)].join(" ") };
}

// --- Open Food Facts ------------------------------------------------------------

/** Names in the missing language, by barcode (translations-off.json). */
export type Translations = Record<string, { he?: string; en?: string }>;

export interface OffResult {
  foods: SeedFood[];
  /** Products of the export sold in Israel. */
  read: number;
  rejected: Record<OffRejection | "not_israel" | "duplicate_barcode", number>;
  /** Foods with a missing name and no translation: the one name serves both languages. */
  untranslated: number;
}

/**
 * Israeli products that can be logged, one per barcode. The same product under two barcodes
 * (two package sizes) stays twice: scanning either package must find it.
 */
export function buildOff(products: readonly OffProduct[], translations: Translations): OffResult {
  const result: OffResult = { foods: [], read: 0, rejected: { bad_barcode: 0, no_name: 0, no_calories: 0, implausible: 0, not_israel: 0, duplicate_barcode: 0 }, untranslated: 0 };
  const seen = new Set<string>();
  for (const product of products) {
    if (!product.countries_tags?.includes("en:israel")) {
      result.rejected.not_israel += 1;
      continue;
    }
    result.read += 1;
    const food = offFood(product);
    if ("rejected" in food) result.rejected[food.rejected] += 1;
    else if (seen.has(food.barcode)) result.rejected.duplicate_barcode += 1;
    else {
      seen.add(food.barcode);
      result.foods.push(offSeed(food, translations[food.barcode] ?? {}));
      const names = translations[food.barcode];
      if ((!food.nameHe && !names?.he) || (!food.nameEn && !names?.en)) result.untranslated += 1;
    }
  }
  return result;
}

function offSeed(food: OffFood, names: { he?: string; en?: string }): SeedFood {
  return { ...offRow(food, names), curated: false, servings: food.servingGrams ? [{ ...OFF_SERVING, grams: food.servingGrams }] : [] };
}
