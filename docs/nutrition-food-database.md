# The nutrition food database and serving/weight logging

## What it is

The nutrition page has a shared **food database** (the same for every user): about 280 common
foods with calories, protein, carbs and fat **per 100 g**, names in Hebrew and English, and
named servings with their weight ("1 slice = 30 g", "1 cup = 180 g").

When you add a food from it you choose:

- **By serving**: how many of which serving (decimals allowed: 1.5 cups).
- **By weight**: grams.

Both give the same numbers for the same amount of food: 2 slices of 30 g = 60 g. A food with
no servings is logged by weight only. The preview shows calories and macros before you save.

Names and serving labels follow the app's language and switch with it. Search finds a food by
its Hebrew or its English name, whatever language the app is in.

Your own foods ("My foods") and everything you already logged are separate and never changed
by the database or by the import script.

## Where the numbers come from

**Israel Ministry of Health, national nutrition database** (data.gov.il, dataset
`nutrition-database`, licence "Other (Open)"). Every food keeps a `source_url` that opens
exactly its record in the source, so any value can be checked.

foodsdictionary.co.il was not used: its `robots.txt` forbids AI agents and its footer
forbids copying without written permission.

The import script never invents or corrects a value. A food with a missing value is skipped,
and foods whose calories differ from 4 × protein + 4 × carbs + 9 × fat by more than 20 % are
listed in the script's report but kept as the source states them (mostly high-fibre
vegetables and legumes, where that rule of thumb is known to be off).

## Files

| File | What it does |
|---|---|
| `packages/core/src/nutrition-seed/manifest.json` | Which foods (by source code), the English name, category, emoji and which servings to offer. No numbers. |
| `packages/core/src/nutrition-seed/build.ts` | Joins the list with the source tables; checks. |
| `packages/core/src/nutrition-seed/seed-base-foods.ts` | Downloads the source, prints the report, writes to the database. |
| `packages/db/drizzle/0017_nutrition_servings_base_foods.sql` | New tables `nutrition_base_foods`, `nutrition_base_food_servings`; new columns on `nutrition_entries`. Additive only. |

## Running the import (on the server)

The migration only creates the empty tables. Fill them once after deploying, and again
whenever the list changes. Running it again is safe: foods are matched by their `slug`, so
the row count stays the same.

```bash
cd ~/home-panel
# Look first: prints what would be imported, writes nothing
docker compose run --rm migrate node_modules/.bin/tsx ../../packages/core/src/nutrition-seed/seed-base-foods.ts --dry-run
# Import
docker compose run --rm migrate node_modules/.bin/tsx ../../packages/core/src/nutrition-seed/seed-base-foods.ts
```

It downloads three tables from data.gov.il (one request every 1.5 seconds) and ends with a
line like `Base foods: 0 -> 280; servings: 0 -> 573.` A second run shows `280 -> 280`.

From a development checkout with `DATABASE_URL` set you can use `pnpm db:seed-foods` instead
(add `--offline` to use the downloaded copy in `data/nutrition-source/`, which git ignores).

## Older phone apps

Apps installed before this change keep working: the server still accepts and returns every
old field. They show base-food entries with the name and serving label in the language they
were logged in, and cannot pick from the new database until they are updated.
