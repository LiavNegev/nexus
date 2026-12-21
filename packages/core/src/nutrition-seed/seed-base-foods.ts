import { createDatabase, schema } from "@panel/db";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSeed, DATASTORE_URL, RESOURCES, validateManifest, type BuildResult, type Manifest, type SourceFood, type SourceWeight } from "./build";

/**
 * Fills the shared food database (nutrition_base_foods + servings) from the Israeli Ministry
 * of Health national nutrition database on data.gov.il. Safe to run again and again:
 * foods are upserted by slug and servings by (food, key), so the row count stays the same.
 * Users' own foods (nutrition_foods) and logged entries are never read or written.
 *
 *   DATABASE_URL=... tsx packages/core/src/nutrition-seed/seed-base-foods.ts [--dry-run] [--offline] [--refresh] [--cache <dir>]
 *
 * --dry-run  build and print the report, write nothing to the database
 * --offline  use only the cached source files (no network)
 * --refresh  download the source again even when cached
 * --cache    where the downloaded source files are kept (default <repo>/data/nutrition-source, git-ignored)
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const USER_AGENT = "Nexus-nutrition-seed/1.0 (self-hosted home panel; one-off import of open data)";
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
    records.push(...body.result.records);
    await sleep(REQUEST_GAP_MS);
    if (records.length >= body.result.total || body.result.records.length === 0) return records;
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
  // The cache only saves downloads next time; a read-only folder (inside a container) is fine.
  await mkdir(cacheDir, { recursive: true })
    .then(() => writeFile(file, JSON.stringify(records)))
    .catch((error: unknown) => console.warn(`Not cached (${error instanceof Error ? error.message : String(error)})`));
  return records;
}

function printReport(result: BuildResult) {
  const perCategory = new Map<string, number>();
  for (const food of result.foods) perCategory.set(food.category, (perCategory.get(food.category) ?? 0) + 1);
  console.log(`\nFoods ready: ${result.foods.length}, servings: ${result.foods.reduce((sum, food) => sum + food.servings.length, 0)}`);
  for (const [category, count] of [...perCategory].sort()) console.log(`  ${category}: ${count}`);
  if (result.skipped.length) {
    console.log(`\nSkipped foods (${result.skipped.length}):`);
    for (const item of result.skipped) console.log(`  ${item.slug}: ${item.reason}`);
  }
  if (result.skippedServings.length) {
    console.log(`\nSkipped servings (${result.skippedServings.length}):`);
    for (const item of result.skippedServings) console.log(`  ${item.slug}/${item.key}: ${item.reason}`);
  }
  if (result.flagged.length) {
    console.log(`\nKept as the source has them, but calories differ from 4·P + 4·C + 9·F by more than 20% (${result.flagged.length}):`);
    for (const item of result.flagged) console.log(`  ${item.slug}: ${item.calories} kcal vs ${item.computed} computed (${Math.round(item.difference * 100)}%)`);
  }
}

async function main() {
  const manifest = JSON.parse(await readFile(path.join(here, "manifest.json"), "utf8")) as Manifest;
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error(`manifest.json is invalid:\n  ${problems.join("\n  ")}`);

  const cacheDir = path.resolve(option("--cache") ?? path.join(repoRoot, "data", "nutrition-source"));
  const foods = await table<SourceFood>(cacheDir, "foods");
  const weights = await table<SourceWeight>(cacheDir, "weights");
  const result = buildSeed(manifest, foods, weights);
  printReport(result);
  if (flag("--dry-run")) {
    console.log("\n--dry-run: nothing written.");
    return;
  }

  const { db, pool } = createDatabase();
  const { nutritionBaseFoods: foodsTable, nutritionBaseFoodServings: servingsTable } = schema;
  try {
    const count = async () => {
      const { rows } = await db.execute<{ foods: number; servings: number }>(
        sql`select (select count(*)::int from nutrition_base_foods) as foods, (select count(*)::int from nutrition_base_food_servings) as servings`,
      );
      return rows[0]!;
    };
    const before = await count();
    await db.transaction(async (tx) => {
      for (const food of result.foods) {
        const { servings, ...values } = food;
        const [row] = await tx
          .insert(foodsTable)
          .values({ ...values, updatedAt: new Date() })
          .onConflictDoUpdate({ target: foodsTable.slug, set: { ...values, updatedAt: new Date() } })
          .returning({ id: foodsTable.id });
        const foodId = row!.id;
        for (const serving of servings) {
          await tx
            .insert(servingsTable)
            .values({ foodId, ...serving })
            .onConflictDoUpdate({ target: [servingsTable.foodId, servingsTable.key], set: { labelHe: serving.labelHe, labelEn: serving.labelEn, grams: serving.grams, sort: serving.sort } });
        }
        // A serving the list no longer offers for this food goes (seed data only; entries keep their numbers).
        const keys = servings.map((serving) => serving.key);
        await tx
          .delete(servingsTable)
          .where(keys.length ? and(eq(servingsTable.foodId, foodId), notInArray(servingsTable.key, keys)) : eq(servingsTable.foodId, foodId));
      }
    });
    const after = await count();
    console.log(`\nBase foods: ${before.foods} -> ${after.foods}; servings: ${before.servings} -> ${after.servings}.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
