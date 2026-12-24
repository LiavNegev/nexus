import type { BaseFoodCategory } from "@panel/db/schema";
import { cleanBarcode, type Nutrients } from "./nutrition";

// Open Food Facts (https://world.openfoodfacts.org): packaged products with barcodes.
// Data: Open Database License (ODbL); attribution is shown wherever its values are.
// Rules followed here: bulk data comes from the nightly export (nutrition-seed), never from the
// API; the API is asked only for one product, when a person scans a barcode we do not have.

export const OFF_SOURCE_NAME = "Open Food Facts (openfoodfacts.org), Open Database License (ODbL) 1.0";
export const OFF_USER_AGENT = "Nexus/2.0 (self-hosted home panel; github.com/LiavNegev/nexus)";
const API = "https://world.openfoodfacts.org/api/v2/product";
const FIELDS = "code,product_name,product_name_he,product_name_en,generic_name,generic_name_he,generic_name_en,lang,brands,quantity,countries_tags,categories_tags,serving_size,serving_quantity,serving_quantity_unit,nutriments,nutrition";

export const offProductUrl = (barcode: string) => `https://world.openfoodfacts.org/product/${barcode}`;

/** The parts of a product record we read. The export and the API share them. */
export interface OffProduct {
  code?: string;
  lang?: string;
  brands?: string | null;
  countries_tags?: string[] | null;
  categories_tags?: string[] | null;
  serving_quantity?: number | string | null;
  serving_quantity_unit?: string | null;
  /** Older records: flat values ("energy-kcal_100g"). */
  nutriments?: Record<string, unknown> | null;
  /** Newer records: values per 100 g or ml under aggregated_set. */
  nutrition?: { aggregated_set?: { per?: string; nutrients?: Record<string, { value?: unknown } | undefined> } | null } | null;
  [field: string]: unknown;
}

export interface OffFood extends Nutrients {
  barcode: string;
  /** Null when the product has no name in that language. */
  nameHe: string | null;
  nameEn: string | null;
  brand: string | null;
  category: BaseFoodCategory;
  /** A macro is missing in the source and counted as 0. */
  incomplete: boolean;
  /** Grams (or ml) in one serving, when stated. */
  servingGrams: number | null;
}

export type OffRejection = "bad_barcode" | "no_name" | "no_calories" | "implausible";

const HEBREW = /[\u05d0-\u05ea]/;
const LATIN = /[a-z]/i;

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 200) : null;
}

/**
 * Names by script, not by field: many products carry their Hebrew name in product_name_en.
 * The field of the right language is tried first.
 */
export function offNames(product: OffProduct): { he: string | null; en: string | null } {
  const inOrder = (fields: string[]) => fields.map((field) => text(product[field])).filter((name): name is string => name !== null);
  const he = inOrder(["product_name_he", "product_name", "product_name_en", "generic_name_he", "generic_name"]).find((name) => HEBREW.test(name)) ?? null;
  const english = ["product_name_en", ...(product.lang === "en" ? ["product_name"] : []), "generic_name_en"];
  const isEnglish = (name: string) => LATIN.test(name) && !HEBREW.test(name);
  // Any other Latin name (French, German) is still the only searchable one we have.
  const en = inOrder(english).find(isEnglish) ?? inOrder(["product_name", "product_name_he"]).find(isEnglish) ?? null;
  return { he, en };
}

const number = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Values per 100 g or ml; null where the source has none. */
export function offValues(product: OffProduct): { calories: number | null; protein: number | null; carbs: number | null; fat: number | null } {
  const set = product.nutrition?.aggregated_set;
  const per100 = set?.per === "100g" || set?.per === "100ml";
  const get = (key: string) => (per100 ? number(set?.nutrients?.[key]?.value) : null) ?? number(product.nutriments?.[`${key}_100g`]);
  const kj = get("energy-kj") ?? get("energy");
  return { calories: get("energy-kcal") ?? (kj === null ? null : kj / 4.184), protein: get("proteins"), carbs: get("carbohydrates"), fat: get("fat") };
}

const CATEGORY_TAGS: readonly [BaseFoodCategory, RegExp][] = [
  ["dairy", /^en:(dairies|milks|cheeses|yogurts|fermented-milk|dairy-desserts|plant-based-milk|butters)/],
  ["drinks", /^en:(beverages$|waters|sodas|juices|coffees|teas|alcoholic)/],
  ["sweets", /^en:(sweet-snacks|confectioneries|chocolates|biscuits|desserts|ice-creams|sweeteners|cakes|candies)/],
  ["legumes", /^en:(legumes|hummus|lentils|chickpeas|tofu)/],
  ["fats-nuts", /^en:(fats|vegetable-oils|nuts|seeds|tahini|olive-oils|nut-butters)/],
  ["protein", /^en:(meats|fishes|seafood|eggs|poultries|meat-alternatives|protein-)/],
  ["dishes", /^en:(meals|pizzas|soups|sandwiches|prepared-)/],
  ["grains", /^en:(breads|pastas|rices|breakfast-cereals|cereals-and-their|flours|crackers|noodles)/],
  ["fruits", /^en:(fruits|dried-fruits)/],
  ["vegetables", /^en:(vegetables|canned-vegetables|pickles)/],
];

export function offCategory(tags: readonly string[] | null | undefined): BaseFoodCategory {
  for (const [category, pattern] of CATEGORY_TAGS) if (tags?.some((tag) => pattern.test(tag))) return category;
  return "other";
}

/** A product as a base food, or why it cannot be one. Values are kept as the source states them. */
export function offFood(product: OffProduct): OffFood | { rejected: OffRejection } {
  const barcode = cleanBarcode(String(product.code ?? ""));
  if (!barcode) return { rejected: "bad_barcode" };
  const names = offNames(product);
  if (!names.he && !names.en) return { rejected: "no_name" };
  const { calories, protein, carbs, fat } = offValues(product);
  if (calories === null) return { rejected: "no_calories" };
  const macros = (protein ?? 0) + (carbs ?? 0) + (fat ?? 0);
  // More than pure fat, more than 100 g in 100 g, or "0 kcal" typed for food that has macros.
  if (calories > 950 || macros > 105 || (calories === 0 && macros > 5)) return { rejected: "implausible" };
  const unit = (product.serving_quantity_unit ?? "g").toLowerCase();
  const serving = unit === "g" || unit === "ml" ? number(product.serving_quantity) : null;
  return {
    barcode,
    nameHe: names.he,
    nameEn: names.en,
    brand: text(product.brands)?.split(",")[0]?.trim().slice(0, 80) || null,
    category: offCategory(product.categories_tags),
    calories,
    protein: protein ?? 0,
    carbs: carbs ?? 0,
    fat: fat ?? 0,
    incomplete: protein === null || carbs === null || fat === null,
    servingGrams: serving !== null && serving > 0 && serving <= 2000 ? serving : null,
  };
}

/** One product by barcode, for one real scan. Null = Open Food Facts does not know it; throws when unreachable. */
export async function fetchOffProduct(barcode: string): Promise<OffProduct | null> {
  const base = process.env.OFF_API_BASE_URL || API;
  const response = await fetch(`${base}/${barcode}?fields=${FIELDS}`, {
    headers: { "user-agent": OFF_USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts answered ${response.status}`);
  const body = (await response.json()) as { status?: number; product?: OffProduct };
  return body.status === 0 || !body.product ? null : { ...body.product, code: body.product.code || barcode };
}
