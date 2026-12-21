import { boolean, date, index, integer, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * How a food's numbers are counted:
 * g    - per 100 grams
 * ml   - per 100 millilitres
 * unit - per one piece or serving (an egg, a slice, a pita); `unitLabel` names it
 */
export type FoodUnit = "g" | "ml" | "unit";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

/**
 * How an entry was logged:
 * serving - a number of named servings (2 slices, 1.5 cups); stored with unit "unit"
 * weight  - an amount in grams or ml; stored with unit "g" or "ml"
 */
export type LogMode = "serving" | "weight";

export type BaseFoodCategory = "grains" | "protein" | "dairy" | "legumes" | "vegetables" | "fruits" | "fats-nuts";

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
  },
  (t) => [uniqueIndex("nutrition_base_foods_slug_idx").on(t.slug)],
);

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
  },
  (t) => [index("nutrition_foods_user_idx").on(t.userId)],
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
