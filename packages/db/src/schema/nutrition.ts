import { boolean, date, index, integer, pgTable, primaryKey, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * How a food's numbers are counted:
 * g    - per 100 grams
 * ml   - per 100 millilitres
 * unit - per one piece or serving (an egg, a slice, a pita); `unitLabel` names it
 */
export type FoodUnit = "g" | "ml" | "unit";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

/** A saved meal is foods eaten together; a recipe also has instructions and a cooked weight. */
export type SavedMealKind = "meal" | "recipe";

/**
 * How an entry was logged:
 * serving - a number of named servings (2 slices, 1.5 cups); stored with unit "unit"
 * weight  - an amount in grams or ml; stored with unit "g" or "ml"
 */
export type LogMode = "serving" | "weight";

export type BaseFoodCategory =
  | "grains" | "protein" | "dairy" | "legumes" | "vegetables" | "fruits" | "fats-nuts"
  // Added with the full import (ADR-027).
  | "dishes" | "sweets" | "drinks" | "other";

/** Which dataset a base food came from: Ministry of Health ("Tzameret") or Open Food Facts. */
export type BaseFoodSource = "moh" | "off";

/** What one "unit" of a food is called; `unitLabel` can still name it freely. */
export type UnitKind = "unit" | "slice" | "serving";

/**
 * The shared food database (the same for every user), filled by the seed script
 * (packages/core/src/nutrition-seed). Values are per 100 g, as the source states them.
 * The script upserts by `slug`, so running it again never makes duplicates. Users' own
 * foods live in nutrition_foods and are never touched by it.
 */
export const nutritionBaseFoods = pgTable(
  "nutrition_base_foods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Stable key the seed script upserts by, e.g. "rice-white-cooked". */
    slug: text("slug").notNull(),
    category: text("category").$type<BaseFoodCategory>().notNull(),
    nameHe: text("name_he").notNull(),
    nameEn: text("name_en").notNull(),
    emoji: text("emoji"),
    calories: real("calories").notNull(),
    protein: real("protein").notNull(),
    carbs: real("carbs").notNull(),
    fat: real("fat").notNull(),
    /** Where the numbers came from, so every value can be checked. */
    source: text("source").notNull(),
    sourceUrl: text("source_url").notNull(),
    /** The item's id in the source (Ministry of Health food code). */
    sourceCode: text("source_code"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    sourceKey: text("source_key").$type<BaseFoodSource>().notNull().default("moh"),
    brand: text("brand"),
    /** Digits only, as Open Food Facts stores it (EAN-13, EAN-8, ...). */
    barcode: text("barcode"),
    /** The name was translated by us, not given by the source. */
    nameHeAuto: boolean("name_he_auto").notNull().default(false),
    nameEnAuto: boolean("name_en_auto").notNull().default(false),
    /** The source gives calories but not every macro; the missing ones are stored as 0. */
    incomplete: boolean("incomplete").notNull().default(false),
    /** One of the hand-picked common foods: ranks first, and is all that older apps download. */
    curated: boolean("curated").notNull().default(false),
    /** Names folded by foldForSearch() (nutrition.ts), written by the import; search reads only these. */
    searchHe: text("search_he").notNull().default(""),
    searchEn: text("search_en").notNull().default(""),
    /** Both names, brand and barcode, folded. */
    searchText: text("search_text").notNull().default(""),
  },
  (t) => [uniqueIndex("nutrition_base_foods_slug_idx").on(t.slug), uniqueIndex("nutrition_base_foods_barcode_idx").on(t.barcode)],
);

/** Household measures of the Ministry of Health dataset (cup, tablespoon, slice, ...). */
export const nutritionMeasures = pgTable("nutrition_measures", {
  code: integer("code").primaryKey(),
  nameHe: text("name_he").notNull(),
  nameEn: text("name_en").notNull(),
});

/** Named servings of a base food ("1 slice" = 30 g), as the source weighs them. */
export const nutritionBaseFoodServings = pgTable(
  "nutrition_base_food_servings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    foodId: uuid("food_id")
      .notNull()
      .references(() => nutritionBaseFoods.id, { onDelete: "cascade" }),
    /** Unique within the food, e.g. "slice". */
    key: text("key").notNull(),
    labelHe: text("label_he").notNull(),
    labelEn: text("label_en").notNull(),
    grams: real("grams").notNull(),
    sort: integer("sort").notNull().default(0),
    /** The source's measure (nutrition_measures.code); null for a package serving. */
    measureCode: integer("measure_code"),
  },
  (t) => [uniqueIndex("nutrition_base_food_servings_food_key_idx").on(t.foodId, t.key)],
);

/** Foods the user saved, with their nutrition values per 100 g/ml or per unit. */
export const nutritionFoods = pgTable(
  "nutrition_foods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    emoji: text("emoji"),
    unit: text("unit").$type<FoodUnit>().notNull(),
    /** Name of one unit, e.g. "slice"; only for unit foods. */
    unitLabel: text("unit_label"),
    /** The usual amount, offered first when adding (grams, ml or units). */
    serving: real("serving").notNull(),
    calories: real("calories").notNull(),
    protein: real("protein").notNull().default(0),
    carbs: real("carbs").notNull().default(0),
    fat: real("fat").notNull().default(0),
    favorite: boolean("favorite").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** The name in the other language, so it is found in both. */
    altName: text("alt_name"),
    barcode: text("barcode"),
    /** What one unit is; null = a plain unit named by `unitLabel`. */
    unitKind: text("unit_kind").$type<UnitKind>(),
    /** Optional: grams (or ml) in one unit. With it, units and weight convert into each other. */
    unitWeight: real("unit_weight"),
  },
  (t) => [index("nutrition_foods_user_idx").on(t.userId), index("nutrition_foods_user_barcode_idx").on(t.userId, t.barcode)],
);

/** Base foods a user starred. */
export const nutritionFavorites = pgTable(
  "nutrition_favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    baseFoodId: uuid("base_food_id")
      .notNull()
      .references(() => nutritionBaseFoods.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.baseFoodId] })],
);

/** A saved meal or recipe: several foods logged together as one entry. */
export const nutritionMeals = pgTable(
  "nutrition_meals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    emoji: text("emoji"),
    /** How many servings the items make together (a pot of soup = 6). */
    portions: real("portions").notNull().default(1),
    kind: text("kind").$type<SavedMealKind>().notNull().default("meal"),
    /** How to prepare it, plain text (recipes). */
    instructions: text("instructions"),
    /** What everything weighs once cooked, in grams; null = the sum of the ingredients stands in (an estimate). */
    finalWeight: real("final_weight"),
    /** The meal it is usually eaten at; only a label and a sort order, the log asks every time. */
    slot: text("slot").$type<MealSlot>(),
    favorite: boolean("favorite").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("nutrition_meals_user_idx").on(t.userId)],
);

/** One food in a saved meal. Numbers are totals for `amount`, copied when the meal was saved. */
export const nutritionMealItems = pgTable(
  "nutrition_meal_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mealId: uuid("meal_id")
      .notNull()
      .references(() => nutritionMeals.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
    foodId: uuid("food_id").references(() => nutritionFoods.id, { onDelete: "set null" }),
    baseFoodId: uuid("base_food_id").references(() => nutritionBaseFoods.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    emoji: text("emoji"),
    amount: real("amount").notNull(),
    unit: text("unit").$type<FoodUnit>().notNull(),
    unitLabel: text("unit_label"),
    unitKind: text("unit_kind").$type<UnitKind>(),
    servingKey: text("serving_key"),
    /** Grams in one unit or serving, when known. */
    servingGrams: real("serving_grams"),
    calories: real("calories").notNull(),
    protein: real("protein").notNull().default(0),
    carbs: real("carbs").notNull().default(0),
    fat: real("fat").notNull().default(0),
  },
  (t) => [index("nutrition_meal_items_meal_idx").on(t.mealId)],
);

/**
 * One thing eaten. The numbers are totals for the amount eaten, copied when it was
 * logged, so editing or deleting a food never changes past days.
 */
export const nutritionEntries = pgTable(
  "nutrition_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The day it counts for, in the user's time zone. */
    day: date("day", { mode: "string" }).notNull(),
    meal: text("meal").$type<MealSlot>().notNull(),
    eatenAt: timestamp("eaten_at", { withTimezone: true }).notNull().defaultNow(),
    foodId: uuid("food_id").references(() => nutritionFoods.id, { onDelete: "set null" }),
    /** Key of a food from the built-in list, when it came from there. */
    builtinKey: text("builtin_key"),
    name: text("name").notNull(),
    emoji: text("emoji"),
    amount: real("amount").notNull(),
    unit: text("unit").$type<FoodUnit>().notNull(),
    unitLabel: text("unit_label"),
    calories: real("calories").notNull(),
    protein: real("protein").notNull().default(0),
    carbs: real("carbs").notNull().default(0),
    fat: real("fat").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Serving or weight. Null only on rows from before this column existed; the migration
     * fills those from `unit` ("unit" = serving, g/ml = weight). `amount` is the quantity
     * in both modes: servings, or grams/ml.
     */
    logMode: text("log_mode").$type<LogMode>(),
    /** The base food it came from; its names follow the app's language. */
    baseFoodId: uuid("base_food_id").references(() => nutritionBaseFoods.id, { onDelete: "set null" }),
    /** Which serving of the base food (serving mode only). */
    servingKey: text("serving_key"),
    /** Grams in one serving when logged (serving mode of a base food), so the weight eaten is known. */
    servingGrams: real("serving_grams"),
    /** What one unit was, for the user's own foods and saved meals. */
    unitKind: text("unit_kind").$type<UnitKind>(),
    /** The saved meal it was logged from. */
    savedMealId: uuid("saved_meal_id").references(() => nutritionMeals.id, { onDelete: "set null" }),
  },
  (t) => [index("nutrition_entries_user_day_idx").on(t.userId, t.day)],
);

/** Daily targets. No row = no goals set yet. */
export const nutritionGoals = pgTable("nutrition_goals", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  calories: integer("calories"),
  protein: integer("protein"),
  carbs: integer("carbs"),
  fat: integer("fat"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
