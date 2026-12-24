import { createDatabase, schema } from "@panel/db";
import { getTableColumns, inArray, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { OffProduct } from "../openfoodfacts";
import { buildMoh, buildOff, DATASTORE_URL, REQUIRED_COLUMNS, RESOURCES, validateManifest, type Manifest, type SeedFood, type SourceFood, type SourceUnit, type SourceWeight, type Translations } from "./build";

/**
 * Fills the shared food database (nutrition_base_foods, servings, measures) with every food of the
 * Israeli Ministry of Health database (data.gov.il) and the Israeli products of Open Food Facts.
 * Safe to run again and again: foods are upserted by slug and servings by (food, key), so the row
 * count stays the same. Users' own foods, saved meals and logged entries are never read or written.
 *
 *   DATABASE_URL=... tsx packages/core/src/nutrition-seed/seed-base-foods.ts [options]
 *
 * --dry-run  build and print the report, write nothing to the database
 * --offline  use only the cached source files (no network)
 * --refresh  download the Ministry of Health tables again even when cached
 * --cache    where the source files are kept (default <repo>/data/nutrition-source, git-ignored)
 *
 * The Open Food Facts part reads off.jsonl from the cache; fetch-off.ts makes it (a long download).
 * Without that file only the Ministry of Health foods are imported, and the report says so.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const USER_AGENT = "Nexus-nutrition-seed/2.0 (self-hosted home panel; import of open data)";
/** At most one request every 1.5 seconds. */
const REQUEST_GAP_MS = 1500;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One whole table of the dataset through the CKAN datastore API, page by page. */
async function download<T>(resourceId: string): Promise<T[]> {
  const records: T[] = [];
  const pageSize = 5000;
  for (let offset = 0; ; offset += pageSize) {
    const url = `${DATASTORE_URL}?${new URLSearchParams({ resource_id: resourceId, limit: String(pageSize), offset: String(offset) }).toString()}`;
    const response = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    if (!response.ok) throw new Error(`data.gov.il answered ${response.status} for ${resourceId}`);
    const body = (await response.json()) as { success: boolean; result: { total: number; records: T[] } };
    if (!body.success) throw new Error(`data.gov.il refused ${resourceId}`);
    for (const record of body.result.records) records.push(record);
    await sleep(REQUEST_GAP_MS);
    if (records.length >= body.result.total) return records;
    if (body.result.records.length === 0) throw new Error(`data.gov.il sent ${records.length} of ${body.result.total} rows for ${resourceId}`);
  }
}

async function table<T>(cacheDir: string, name: keyof typeof RESOURCES): Promise<T[]> {
  const file = path.join(cacheDir, `${name}.json`);
  if (!flag("--refresh")) {
    const cached = await readFile(file, "utf8").catch(() => null);
    if (cached) return JSON.parse(cached) as T[];
  }
  if (flag("--offline")) throw new Error(`--offline, and ${file} is not cached`);
  console.log(`Downloading ${name} from data.gov.il ...`);
  const records = await download<T>(RESOURCES[name]);
  const missing = REQUIRED_COLUMNS[name].filter((column) => !(column in (records[0] as object)));
  if (missing.length) throw new Error(`the ${name} table no longer has: ${missing.join(", ")}`);
  // The cache only saves downloads next time; a read-only folder (inside a container) is fine.
  await mkdir(cacheDir, { recursive: true })
    .then(() => writeFile(file, JSON.stringify(records)))
    .catch((error: unknown) => console.warn(`Not cached (${error instanceof Error ? error.message : String(error)})`));
  return records;
}

async function offProducts(cacheDir: string): Promise<OffProduct[] | null> {
  const text = await readFile(path.join(cacheDir, "off.jsonl"), "utf8").catch(() => null);
  return text === null ? null : text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as OffProduct);
}

/** Every column but the keys takes the new row's value. */
function overwrite(table: PgTable, keys: readonly string[]): Record<string, SQL> {
  return Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([name]) => !keys.includes(name))
      .map(([name, column]) => [name, sql.raw(`excluded."${column.name}"`)]),
  );
}

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

async function main() {
  const manifest = JSON.parse(await readFile(path.join(here, "manifest.json"), "utf8")) as Manifest;
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(`manifest.json is invalid:\n  ${problems.join("\n  ")}`);
  const translations = JSON.parse(await readFile(path.join(here, "translations-off.json"), "utf8")) as Translations;

  const cacheDir = path.resolve(option("--cache") ?? path.join(repoRoot, "data", "nutrition-source"));
  const sourceFoods = await table<SourceFood>(cacheDir, "foods");
  const units = await table<SourceUnit>(cacheDir, "units");
  const weights = await table<SourceWeight>(cacheDir, "weights");
  const moh = buildMoh(manifest, sourceFoods, units, weights);
  const mohServings = moh.foods.reduce((sum, food) => sum + food.servings.length, 0);
  console.log(`\nMinistry of Health: ${sourceFoods.length} foods read, ${moh.foods.length} ready, ${moh.skipped.length} skipped; ${moh.foods.filter((food) => food.incomplete).length} lack a macro, ${moh.foods.filter((food) => food.nameEnAuto).length} English names are ours`);
  for (const item of moh.skipped) console.log(`  skipped ${item.code} ${item.name}: ${item.reason}`);
  console.log(`  Measures: ${units.length} read, ${moh.measures.length} ready. Weights: ${weights.length} read, ${mohServings} ready`);
  for (const item of moh.skippedWeights) console.log(`  weights not used, ${item.reason}: ${item.count}`);

  const products = await offProducts(cacheDir);
  const off = products && buildOff(products, translations);
  if (off) {
    console.log(`\nOpen Food Facts: ${off.read} Israeli products read, ${off.foods.length} ready, not used: ${JSON.stringify(off.rejected)}`);
    console.log(`  ${off.foods.filter((food) => food.nameEnAuto).length} English and ${off.foods.filter((food) => food.nameHeAuto).length} Hebrew names are ours, ${off.untranslated} foods still have one language only; ${off.foods.filter((food) => food.incomplete).length} lack a macro`);
  } else console.log(`\nOpen Food Facts: skipped, no off.jsonl in ${cacheDir} (run fetch-off.ts first)`);

  const foods: SeedFood[] = [...moh.foods, ...(off?.foods ?? [])];
  if (flag("--dry-run")) {
    console.log("\n--dry-run: nothing written.");
    return;
  }

  const { db, pool } = createDatabase();
  const { nutritionBaseFoods: foodsTable, nutritionBaseFoodServings: servingsTable, nutritionMeasures: measuresTable } = schema;
  try {
    const count = async () => {
      const { rows } = await db.execute<{ moh: number; off: number; servings: number; measures: number }>(
        sql`select (select count(*)::int from nutrition_base_foods where source_key = 'moh') as moh, (select count(*)::int from nutrition_base_foods where source_key = 'off') as off,
          (select count(*)::int from nutrition_base_food_servings) as servings, (select count(*)::int from nutrition_measures) as measures`,
      );
      return rows[0]!;
    };
    const before = await count();
    await db.transaction(async (tx) => {
      for (const part of chunks(moh.measures, 500)) await tx.insert(measuresTable).values(part).onConflictDoUpdate({ target: measuresTable.code, set: overwrite(measuresTable, ["code"]) });
      const updatedAt = new Date();
      for (const part of chunks(foods, 500)) {
        const rows = await tx
          .insert(foodsTable)
          .values(part.map(({ servings: _servings, ...values }) => (void _servings, { ...values, updatedAt })))
          .onConflictDoUpdate({ target: foodsTable.slug, set: overwrite(foodsTable, ["id", "slug"]) })
          .returning({ id: foodsTable.id, slug: foodsTable.slug });
        const ids = new Map(rows.map((row) => [row.slug, row.id]));
        const servings = part.flatMap((food) => food.servings.map((serving) => ({ foodId: ids.get(food.slug)!, ...serving })));
        // Servings the source no longer has go (shared data only; entries keep their own numbers).
        const wanted = new Set(servings.map((serving) => `${serving.foodId}|${serving.key}`));
        const existing = await tx.select({ id: servingsTable.id, foodId: servingsTable.foodId, key: servingsTable.key }).from(servingsTable).where(inArray(servingsTable.foodId, [...ids.values()]));
        for (const stale of chunks(existing.filter((row) => !wanted.has(`${row.foodId}|${row.key}`)), 500)) {
          await tx.delete(servingsTable).where(
            inArray(
              servingsTable.id,
              stale.map((row) => row.id),
            ),
          );
        }
        for (const some of chunks(servings, 1000)) await tx.insert(servingsTable).values(some).onConflictDoUpdate({ target: [servingsTable.foodId, servingsTable.key], set: overwrite(servingsTable, ["id", "foodId", "key"]) });
      }
    });
    const after = await count();
    const change = (key: keyof typeof after) => `${before[key]} -> ${after[key]}`;
    console.log(`\nIn the database: Ministry of Health ${change("moh")}, Open Food Facts ${change("off")}, servings ${change("servings")}, measures ${change("measures")}.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
