# The food database

Nutrition searches one shared food database, the same for every user, in Hebrew and English whatever
language the screen is in. Your own foods ("My foods"), saved meals and logged days are separate: the
import never reads or changes them.

## Where the foods come from

| Source | What | Licence |
|---|---|---|
| **Israel Ministry of Health ("Tzameret")**, data.gov.il dataset `nutrition-database` | Every food (4,624) and household measure (108 measures, about 19,000 weights such as "1 slice = 28 g") | Other (Open) |
| **Open Food Facts**, nightly export | Packaged products sold in Israel, with barcodes (9,689 in the export of 2026-12-23, of which 7,715 have calories) | Open Database License (ODbL) 1.0 |

foodsdictionary.co.il is not used: its `robots.txt` forbids it and its footer forbids copying without
written permission.

**Attribution.** Open Food Facts asks that every screen showing its data names it and links to it and to
the ODbL. The web and the app do this; keep it when you change those screens. The translated names in
`translations-off.json` are derived from its data and are under the same ODbL licence.

Rules the import follows:

- Numbers come from the source as they are. A food with no calories is skipped. One that lacks protein,
  carbs or fat is kept with 0 there and marked `incomplete` (the screens say so).
- Open Food Facts products with impossible values (over 950 kcal per 100 g, or 0 kcal with macros) are skipped.
- One row per barcode. The same product in two package sizes stays twice, so scanning either one works.
- A name missing in one language is translated by us and marked (`name_en_auto`, `name_he_auto`).
  A new product without a translation yet uses its one name for both.
- About 280 common foods are hand-picked (`manifest.json`): nicer names, and first in the results.

## How search works

`GET /api/v1/nutrition/search?q=...` returns pages of 30. Every word of the query must appear in the
food's Hebrew name, English name, brand or barcode; order does not matter and a part of a word is
enough. Apostrophes and quotes are ignored (קוטג = קוטג'). The order is: your own foods, then whole
names, whole words, common foods, short names. The phone never downloads the database.

Scanning a barcode looks in your foods, then in this database, then asks Open Food Facts for that one
product (and keeps it here). If nobody knows it, a new food opens with the barcode filled in.

## Files

| File | What it does |
|---|---|
| `packages/core/src/nutrition-seed/fetch-off.ts` | Reads the Open Food Facts export and keeps the Israeli products. |
| `packages/core/src/nutrition-seed/seed-base-foods.ts` | Downloads the Ministry of Health tables, prints a report, writes the database. |
| `packages/core/src/nutrition-seed/build.ts` | Turns source rows into foods; all the rules above. |
| `packages/core/src/nutrition-seed/manifest.json`, `measures.ts`, `translations-off.json` | The hand-picked list, English measure names, translated product names. |
| `packages/core/src/openfoodfacts.ts` | Reads one Open Food Facts product (shared by the import and the barcode scan). |
| `packages/core/src/nutrition-search.ts` | Search and barcode lookup. |
| `packages/db/drizzle/0018_nutrition_full_database.sql` | New tables and columns. Additive only. |

## Running the import (on the server)

Running it again is safe: foods are matched by a fixed key, so the counts stay the same.

```bash
cd ~/dev/home-panel
# 1. Open Food Facts: streams a 14 GB file and keeps about 6 MB. About 10 minutes. Skip it to keep the last download.
pnpm --filter @panel/db exec tsx ../core/src/nutrition-seed/fetch-off.ts

# 2. Look first: downloads the Ministry of Health tables and prints the report, writes nothing
pnpm db:seed-foods --refresh --dry-run

# 3. Import into the live install (read-only access to the downloaded files)
cd ~/home-panel
docker compose run --rm -v ~/dev/home-panel/data/nutrition-source:/source:ro migrate \
  node_modules/.bin/tsx ../../packages/core/src/nutrition-seed/seed-base-foods.ts --offline --cache /source
```

It ends with a line like `In the database: Ministry of Health 4624 -> 4624, Open Food Facts 7715 -> 7715, ...`.
Downloads go to `data/nutrition-source/`, which git ignores. Products that disappear from a source stay
in the database, so favorites and saved meals keep working.

## Older phone apps

Apps installed before this change keep working. They download `GET /nutrition/base-foods`, which still
answers with only the hand-picked foods, and they never send the new fields, which then stay as they are.
