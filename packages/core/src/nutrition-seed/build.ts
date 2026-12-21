import type { BaseFoodCategory } from "@panel/db/schema";

// Pure part of the base-food seed: joins the hand-picked list (manifest.json, which holds
// only item codes, translated names and which servings to offer) with the source tables.
// Every number comes from the source: nothing is filled in, rounded or corrected here.

export const SOURCE_NAME = "Israel Ministry of Health national nutrition database (data.gov.il, dataset nutrition-database)";
export const DATASTORE_URL = "https://data.gov.il/api/3/action/datastore_search";
/** The three tables of the dataset (CKAN resource ids). */
export const RESOURCES = {
  foods: "c3cb0630-0650-46c1-a068-82d575c094b2",
  units: "98fb46fe-e8de-4067-94d2-b0a8ea4269da",
  weights: "755d28c0-75f7-40e1-9c8c-ecdd106f9b2d",
} as const;

export const CATEGORIES: readonly BaseFoodCategory[] = ["grains", "protein", "dairy", "legumes", "vegetables", "fruits", "fats-nuts"];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface ManifestServing {
  key: string;
  /** The source's unit code (e.g. 103 = medium unit, 200 = cup, 300 = tablespoon). */
  unit: number;
  labelHe: string;
  labelEn: string;
}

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
  shmmitzrach: string | null;
  english_name?: string | null;
  food_energy: number | string | null;
  protein: number | string | null;
  carbohydrates: number | string | null;
  total_fat: number | string | null;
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
  servings: SeedServing[];
}

export interface Flag {
  slug: string;
  calories: number;
  /** 4·protein + 4·carbs + 9·fat. */
  computed: number;
  /** (calories − computed) / computed. */
  difference: number;
}

export interface BuildResult {
  foods: SeedFood[];
  skipped: { slug: string; reason: string }[];
  skippedServings: { slug: string; key: string; reason: string }[];
  /** Kept as the source has them; listed for a human to look at. */
  flagged: Flag[];
}

/** A number from the source, or null when it is missing (never 0 for a blank). */
export function sourceNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A link that answers with exactly this item of the source, so every value can be checked. */
export function sourceUrl(code: number): string {
  const params = new URLSearchParams({ resource_id: RESOURCES.foods, filters: JSON.stringify({ Code: code }) });
  return `${DATASTORE_URL}?${params.toString()}`;
}

/** Calories off by more than 20% from 4/4/9 kcal per gram of protein, carbs and fat. */
export function atwaterFlag(slug: string, calories: number, protein: number, carbs: number, fat: number): Flag | null {
  const computed = 4 * protein + 4 * carbs + 9 * fat;
  if (computed === 0 && calories === 0) return null;
  const difference = computed === 0 ? Infinity : (calories - computed) / computed;
  return Math.abs(difference) > 0.2 ? { slug, calories, computed: Math.round(computed * 10) / 10, difference } : null;
}

/** Problems that make the manifest itself wrong (not the data): any one stops the seed. */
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
      if (!SLUG.test(serving.key) || keys.has(serving.key)) problems.push(`bad serving key: ${food.slug}/${serving.key}`);
      keys.add(serving.key);
      if (!serving.labelHe.trim() || !serving.labelEn.trim() || serving.labelHe.length > 30 || serving.labelEn.length > 30) {
        problems.push(`bad serving label: ${food.slug}/${serving.key}`);
      }
    }
  }
  return problems;
}

export function buildSeed(manifest: Manifest, sourceFoods: readonly SourceFood[], weights: readonly SourceWeight[]): BuildResult {
  const byCode = new Map(sourceFoods.map((food) => [String(food.Code), food]));
  const grams = new Map<string, number | null>();
  for (const row of weights) grams.set(`${String(row.mmitzrach)}|${String(row.mida)}`, sourceNumber(row.mishkal));

  const result: BuildResult = { foods: [], skipped: [], skippedServings: [], flagged: [] };
  for (const item of manifest.foods) {
    const source = byCode.get(String(item.code));
    if (!source) {
      result.skipped.push({ slug: item.slug, reason: `code ${item.code} not in the source` });
      continue;
    }
    const calories = sourceNumber(source.food_energy);
    const protein = sourceNumber(source.protein);
    const carbs = sourceNumber(source.carbohydrates);
    const fat = sourceNumber(source.total_fat);
    if (calories === null || protein === null || carbs === null || fat === null) {
      result.skipped.push({ slug: item.slug, reason: "a value (kcal, protein, carbs or fat) is missing in the source" });
      continue;
    }
    const nameHe = (item.nameHe ?? source.shmmitzrach ?? "").trim();
    if (!nameHe) {
      result.skipped.push({ slug: item.slug, reason: "no Hebrew name" });
      continue;
    }
    const servings: SeedServing[] = [];
    item.servings.forEach((serving, index) => {
      const weight = grams.get(`${item.code}|${serving.unit}`);
      if (weight === undefined || weight === null || weight <= 0) {
        result.skippedServings.push({ slug: item.slug, key: serving.key, reason: `no weight for unit ${serving.unit} in the source` });
        return;
      }
      servings.push({ key: serving.key, labelHe: serving.labelHe.trim(), labelEn: serving.labelEn.trim(), grams: weight, sort: index });
    });
    const flag = atwaterFlag(item.slug, calories, protein, carbs, fat);
    if (flag) result.flagged.push(flag);
    result.foods.push({
      slug: item.slug,
      category: item.category,
      nameHe,
      nameEn: item.nameEn.trim(),
      emoji: item.emoji,
      calories,
      protein,
      carbs,
      fat,
      source: SOURCE_NAME,
      sourceUrl: sourceUrl(item.code),
      sourceCode: String(item.code),
      servings,
    });
  }
  return result;
}
