import { schema, type Database } from "@panel/db";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { listMeals, type SavedMealView } from "./nutrition-meals";
import { cleanBarcode, foldForSearch, isInStoreBarcode, searchWords } from "./nutrition";
import { getBaseFoodByBarcode, getBaseFoods, toFood, type BaseFoodView, type FoodView } from "./nutrition-store";
import { fetchOffProduct, OFF_SOURCE_NAME, offFood, offNames, offProductUrl, type OffFood } from "./openfoodfacts";
import { guessItemEmoji } from "./shopping-emoji";

const { nutritionBaseFoods, nutritionBaseFoodServings, nutritionFoods } = schema;

/** The user's own meals, recipes and foods first, then the shared database. */
export type FoodHit = { kind: "mine"; food: FoodView } | { kind: "base"; food: BaseFoodView } | { kind: "meal"; food: SavedMealView };

export interface FoodSearchPage {
  items: FoodHit[];
  /** Every match, not only this page. */
  total: number;
  offset: number;
  /** Null on the last page. */
  nextOffset: number | null;
}

export const SEARCH_PAGE = 30;
export const SEARCH_PAGE_MAX = 50;

const like = (word: string) => word.replace(/[\\%_]/g, "\\$&");

/**
 * How well a food fits, computed by Postgres. The whole name beats its beginning, a whole word
 * beats part of one ("חלב" is milk before it is "חלבה"), then the common foods, then the short names.
 */
function rank(words: readonly string[]): SQL<number> {
  const he = nutritionBaseFoods.searchHe;
  const en = nutritionBaseFoods.searchEn;
  const text = nutritionBaseFoods.searchText;
  const phrase = words.join(" ");
  const p = like(phrase);
  const whole = words.map((word) => sql`(case when ' ' || ${text} || ' ' like ${`% ${like(word)} %`} then 1 else 0 end)`);
  const start = words.map((word) => sql`(case when ' ' || ${text} like ${`% ${like(word)}%`} then 1 else 0 end)`);
  return sql<number>`(
    case when ${he} = ${phrase} or ${en} = ${phrase} then 60
         when ${he} like ${`${p} %`} or ${en} like ${`${p} %`} then 40
         when ${he} like ${`${p}%`} or ${en} like ${`${p}%`} then 20
         when ' ' || ${text} || ' ' like ${`% ${p} %`} then 15
         else 0 end
    + 30.0 * (${sql.join(whole, sql` + `)}) / ${words.length}::int
    + 20.0 * (${sql.join(start, sql` + `)}) / ${words.length}::int
    + case when ${nutritionBaseFoods.curated} then 25 else 0 end
    + case when ${nutritionBaseFoods.sourceKey} = 'moh' then 5 else 0 end
    - case when ${he} like 'ffq%' then 60 else 0 end
  )`;
}

/**
 * Finds foods by any words of their Hebrew or English name, brand or barcode, in any order,
 * whatever language the screen is in. An empty query finds nothing. Saved meals and recipes come
 * only when asked for: installed apps from before they were hits do not know that kind.
 */
export async function searchFoods(db: Database, userId: string, query: string, offset = 0, limit = SEARCH_PAGE, withMeals = false): Promise<FoodSearchPage> {
  const words = searchWords(query);
  if (words.length === 0) return { items: [], total: 0, offset, nextOffset: null };

  // A person has tens of own foods, so folding them here keeps one definition of "the same word".
  const foods = (await db.select().from(nutritionFoods).where(eq(nutritionFoods.userId, userId)))
    .map((row) => ({ row, name: foldForSearch(row.name), text: foldForSearch(`${row.name} ${row.altName ?? ""} ${row.barcode ?? ""}`) }))
    .filter(({ text }) => words.every((word) => text.includes(word)))
    .sort((a, b) => Number(b.row.favorite) - Number(a.row.favorite) || a.name.length - b.name.length || a.row.id.localeCompare(b.row.id));

  const meals = withMeals
    ? (await listMeals(db, userId))
        .filter((meal) => {
          const text = foldForSearch(meal.name);
          return words.every((word) => text.includes(word));
        })
        .map((food) => ({ kind: "meal" as const, food }))
    : [];
  const own: FoodHit[] = [...meals, ...foods.map(({ row }) => ({ kind: "mine" as const, food: toFood(row) }))];

  const matches = and(...words.map((word) => sql`${nutritionBaseFoods.searchText} like ${`%${like(word)}%`}`));
  const baseOffset = Math.max(0, offset - own.length);
  const ownPage = own.slice(offset, offset + limit);
  const baseLimit = limit - ownPage.length;
  const [counted, ids] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(nutritionBaseFoods).where(matches),
    baseLimit > 0
      ? db
          .select({ id: nutritionBaseFoods.id })
          .from(nutritionBaseFoods)
          .where(matches)
          // The id last makes the order total, so pages neither repeat nor skip a food.
          .orderBy(desc(rank(words)), sql`least(length(${nutritionBaseFoods.searchHe}), length(${nutritionBaseFoods.searchEn}))`, nutritionBaseFoods.slug)
          .limit(baseLimit)
          .offset(baseOffset)
      : Promise.resolve([]),
  ]);
  const base = await getBaseFoods(
    db,
    ids.map((row) => row.id),
  );
  const items: FoodHit[] = [...ownPage, ...base.map((food) => ({ kind: "base" as const, food }))];
  const total = own.length + (counted[0]?.count ?? 0);
  const next = offset + items.length;
  return { items, total, offset, nextOffset: items.length > 0 && next < total ? next : null };
}

/** The search columns of a base food; the import and the barcode lookup both write them. */
export function searchColumns(food: { nameHe: string; nameEn: string; brand: string | null; barcode: string | null }) {
  const searchHe = foldForSearch(food.nameHe);
  const searchEn = foldForSearch(food.nameEn);
  return { searchHe, searchEn, searchText: [searchHe, searchEn, foldForSearch(food.brand ?? ""), food.barcode ?? ""].filter(Boolean).join(" ") };
}

/** One Open Food Facts product as a row of the shared database. `names` fills a missing language. */
export function offRow(food: OffFood, names: { he?: string; en?: string } = {}) {
  const nameHe = food.nameHe ?? names.he ?? food.nameEn!;
  const nameEn = food.nameEn ?? names.en ?? food.nameHe!;
  return {
    slug: `off-${food.barcode}`,
    category: food.category,
    nameHe,
    nameEn,
    emoji: guessItemEmoji(nameHe) ?? guessItemEmoji(nameEn),
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    source: OFF_SOURCE_NAME,
    sourceUrl: offProductUrl(food.barcode),
    sourceCode: food.barcode,
    sourceKey: "off" as const,
    brand: food.brand,
    barcode: food.barcode,
    nameHeAuto: food.nameHe === null,
    nameEnAuto: food.nameEn === null,
    incomplete: food.incomplete,
    ...searchColumns({ nameHe, nameEn, brand: food.brand, barcode: food.barcode }),
  };
}

export interface BarcodeResult {
  barcode: string;
  /** The food, from the user's own foods, the shared database or (then saved there) Open Food Facts. */
  hit: FoodHit | null;
  /** When there is no food: what Open Food Facts does know, to start a new one with. */
  draft: { name: string | null; brand: string | null } | null;
  /** Open Food Facts could not be asked, so "not found" is not certain. */
  lookupFailed: boolean;
}

/** Local first, then Open Food Facts. Null when it is not a barcode. */
export async function findBarcode(db: Database, userId: string, value: string): Promise<BarcodeResult | null> {
  const barcode = cleanBarcode(value);
  if (!barcode) return null;
  const found = (hit: FoodHit): BarcodeResult => ({ barcode, hit, draft: null, lookupFailed: false });
  const [mine] = await db
    .select()
    .from(nutritionFoods)
    .where(and(eq(nutritionFoods.userId, userId), eq(nutritionFoods.barcode, barcode)))
    .orderBy(desc(nutritionFoods.createdAt))
    .limit(1);
  if (mine) return found({ kind: "mine", food: toFood(mine) });
  if (isInStoreBarcode(barcode)) return { barcode, hit: null, draft: null, lookupFailed: false };
  const base = await getBaseFoodByBarcode(db, barcode);
  if (base) return found({ kind: "base", food: base });

  try {
    const product = await fetchOffProduct(barcode);
    if (!product) return { barcode, hit: null, draft: null, lookupFailed: false };
    // Keyed by what was scanned, so the next scan finds it here whatever the source calls it.
    const food = offFood({ ...product, code: barcode });
    if ("rejected" in food) {
      const names = offNames(product);
      const brand = typeof product.brands === "string" ? product.brands.split(",")[0]!.trim() || null : null;
      return { barcode, hit: null, draft: { name: names.he ?? names.en, brand }, lookupFailed: false };
    }
    await saveOffFood(db, food);
    const saved = await getBaseFoodByBarcode(db, barcode);
    return saved ? found({ kind: "base", food: saved }) : { barcode, hit: null, draft: null, lookupFailed: false };
  } catch {
    return { barcode, hit: null, draft: null, lookupFailed: true };
  }
}

async function saveOffFood(db: Database, food: OffFood): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.insert(nutritionBaseFoods).values(offRow(food)).onConflictDoNothing().returning({ id: nutritionBaseFoods.id });
    if (row && food.servingGrams) {
      await tx.insert(nutritionBaseFoodServings).values({ foodId: row.id, ...OFF_SERVING, grams: food.servingGrams }).onConflictDoNothing();
    }
  });
}

/** The serving a package states ("serving size 30 g"). */
export const OFF_SERVING = { key: "serving", labelHe: "מנה", labelEn: "serving", sort: 0, measureCode: null } as const;
