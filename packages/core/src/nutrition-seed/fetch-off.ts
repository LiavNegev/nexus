import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import { OFF_USER_AGENT } from "../openfoodfacts";

/**
 * Open Food Facts asks for bulk data to be taken from its nightly export, not from the API. The
 * export is one 14 GB file of every product in the world; this reads it as a stream (nothing big is
 * stored) and keeps the few fields we use of products sold in Israel, in off.jsonl.
 *
 *   tsx packages/core/src/nutrition-seed/fetch-off.ts [--cache <dir>] [--from <file.jsonl[.gz]>]
 */
export const EXPORT_URL = "https://static.openfoodfacts.org/data/openfoodfacts-products.jsonl.gz";
const KEEP = ["code", "lang", "brands", "countries_tags", "categories_tags", "serving_quantity", "serving_quantity_unit", "product_name", "product_name_he", "product_name_en", "generic_name", "generic_name_he", "generic_name_en"];
const VALUES = ["energy-kcal", "energy-kj", "energy", "proteins", "carbohydrates", "fat"];

/** The fields we use, in the shape both the old and the new records share. */
export function slim(product: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of KEEP) if (product[key] !== undefined && product[key] !== null && product[key] !== "") out[key] = product[key];
  const nutriments = product.nutriments as Record<string, unknown> | undefined;
  const old = Object.fromEntries(VALUES.flatMap((key) => (nutriments?.[`${key}_100g`] === undefined ? [] : [[`${key}_100g`, nutriments[`${key}_100g`]]])));
  if (Object.keys(old).length) out.nutriments = old;
  const set = (product.nutrition as { aggregated_set?: { per?: string; nutrients?: Record<string, { value?: unknown }> } } | undefined)?.aggregated_set;
  if (set?.nutrients) out.nutrition = { aggregated_set: { per: set.per, nutrients: Object.fromEntries(VALUES.flatMap((key) => (set.nutrients![key]?.value === undefined ? [] : [[key, { value: set.nutrients![key]!.value }]]))) } };
  return out;
}

async function main() {
  const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const cache = path.resolve(option("--cache") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../..", "data", "nutrition-source"));
  const from = option("--from");
  await mkdir(cache, { recursive: true });
  let input: Readable;
  if (from) input = createReadStream(from);
  else {
    const response = await fetch(EXPORT_URL, { headers: { "user-agent": OFF_USER_AGENT } });
    if (!response.ok || !response.body) throw new Error(`Open Food Facts answered ${response.status}`);
    input = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  }
  // A broken download must fail the run, not end it early with half the products.
  const lines = !from || from.endsWith(".gz") ? input.on("error", (error) => unzip.destroy(error)).pipe(unzip) : input;
  const target = path.join(cache, "off.jsonl");
  const output = createWriteStream(`${target}.part`);
  let read = 0;
  let kept = 0;
  for await (const line of createInterface({ input: lines, crlfDelay: Infinity })) {
    read += 1;
    if (!line.includes('"en:israel"')) continue;
    const product = JSON.parse(line) as Record<string, unknown>;
    if (!Array.isArray(product.countries_tags) || !product.countries_tags.includes("en:israel")) continue;
    output.write(`${JSON.stringify(slim(product))}\n`);
    kept += 1;
  }
  await new Promise<void>((resolve, reject) => output.on("error", reject).end(() => resolve()));
  await rename(`${target}.part`, target);
  console.log(`Read ${read} products, kept ${kept} sold in Israel -> ${target}`);
}

const unzip = createGunzip();
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error("Failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
