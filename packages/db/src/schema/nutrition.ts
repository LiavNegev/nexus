import { boolean, date, index, integer, pgTable, real, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * How a food's numbers are counted:
 * g    - per 100 grams
 * ml   - per 100 millilitres
 * unit - per one piece or serving (an egg, a slice, a pita); `unitLabel` names it
 */
export type FoodUnit = "g" | "ml" | "unit";

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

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
