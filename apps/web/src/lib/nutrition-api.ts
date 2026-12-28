import "server-only";
import { addDays, cleanBarcode, FOOD_UNITS, isDay, LOG_MODES, MEALS, plausibleWeighed, todayIn, UNIT_KINDS, type Nutrients } from "@panel/core/nutrition";
import { getNutritionDay } from "@panel/core/nutrition-store";
import { isSingleEmoji } from "@panel/core/shopping-emoji";
import { getDb } from "@panel/db";
import type { FoodUnit, LogMode, MealSlot, UnitKind } from "@panel/db/schema";
import { NextResponse } from "next/server";
import { z } from "zod";

export const timeZone = () => process.env.TZ || "Asia/Jerusalem";
export const today = () => todayIn(timeZone());

// No year 0000 and nothing after tomorrow (a little slack for a phone a time zone away).
const day = z.string().refine((value) => isDay(value) && value >= "2000-01-01" && value <= addDays(today(), 1), "invalid_day");
const meal = z.enum(MEALS as [MealSlot, ...MealSlot[]]);
const unit = z.enum(FOOD_UNITS as [FoodUnit, ...FoodUnit[]]);
const emoji = z.string().trim().refine(isSingleEmoji, "not_an_emoji").nullable();
// Names from the official database run to 145 characters.
const name = z.string().trim().min(1).max(200);
const unitLabel = z
  .string()
  .trim()
  .max(60)
  .transform((value) => value || null)
  .nullable();
const grams = z.number().min(0).max(1000);
const nutrients = z.object({ calories: z.number().min(0).max(20000), protein: grams, carbs: grams, fat: grams });

/**
 * Values per 100 g or ml cannot hold more than 100 g of protein, carbs and fat together,
 * or much more than pure fat's 900 kcal. Per unit (a pizza, a shake) anything sane goes.
 */
export function plausiblePer(unit: FoodUnit, per: Nutrients): boolean {
  if (unit === "unit") return per.calories <= 5000 && per.protein + per.carbs + per.fat <= 1000;
  return plausibleWeighed(per);
}
const amount = z.number().gt(0).max(100000);
const unitKind = z.enum(UNIT_KINDS as [UnitKind, ...UnitKind[]]).nullable();
/** Grams (or ml) in one unit; null = not known. */
const unitWeight = z.number().gt(0).max(20000).nullable();
const barcode = z
  .string()
  .max(40)
  .nullable()
  .transform((value, context) => {
    if (value === null || value.trim() === "") return null;
    const clean = cleanBarcode(value);
    if (!clean) context.addIssue({ code: "custom", message: "invalid_barcode" });
    return clean;
  });
const altName = z
  .string()
  .trim()
  .max(200)
  .transform((value) => value || null)
  .nullable();

export const entryCreateSchema = z.object({
  day,
  meal,
  name,
  emoji: emoji.optional().default(null),
  amount,
  unit,
  unitLabel: unitLabel.optional().default(null),
  /** Per 100 g/ml or per unit. */
  per: nutrients,
  foodId: z.uuid().nullable().optional(),
  builtinKey: z.string().max(40).nullable().optional(),
  /** Also keep it in "my foods" for next time. */
  saveFood: z.boolean().optional(),
  // Added with serving/weight logging. All optional, so older apps that never send them keep working.
  /** Serving or weight; defaults from `unit` ("unit" = serving). */
  mode: z.enum(LOG_MODES as [LogMode, ...LogMode[]]).optional(),
  /** A food of the shared database: the server takes its values, not `per`. */
  baseFoodId: z.uuid().nullable().optional(),
  /** Which of the base food's servings (serving mode). */
  servingKey: z.string().max(40).nullable().optional(),
  // Added with unit conversion (ADR-027). Optional for the same reason.
  /** What one unit is, for typed foods; a saved food brings its own. */
  unitKind: unitKind.optional(),
  /** With saveFood: kept on the new food. */
  unitWeight: unitWeight.optional(),
  barcode: barcode.optional(),
}).refine((entry) => plausiblePer(entry.unit, entry.per), "implausible_values");

export const entryPatchSchema = z
  .object({
    amount: amount.optional(),
    meal: meal.optional(),
    day: day.optional(),
    /** Counts the entry another way (units or grams); the food eaten stays the same unless `amount` is sent too. */
    unit: unit.optional(),
    /** A base food's serving the units are. */
    servingKey: z.string().max(40).optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, "empty");

const foodFields = z.object({
  name,
  emoji: emoji.optional().default(null),
  unit,
  unitLabel: unitLabel.optional().default(null),
  serving: amount,
  calories: nutrients.shape.calories,
  protein: grams,
  carbs: grams,
  fat: grams,
  favorite: z.boolean().optional(),
  // No defaults here: an older app that does not send these must not clear them.
  altName: altName.optional(),
  barcode: barcode.optional(),
  unitKind: unitKind.optional(),
  unitWeight: unitWeight.optional(),
});

/** Older apps show `unitLabel` only, so a slice or serving without its own label gets one. */
export function legacyUnitLabel(kind: UnitKind | null | undefined, label: string | null | undefined): string | null {
  return label ?? (kind === "slice" ? "פרוסה" : kind === "serving" ? "מנה" : null);
}

const mealItem = z
  .object({
    foodId: z.uuid().nullable().optional(),
    baseFoodId: z.uuid().nullable().optional(),
    servingKey: z.string().max(40).nullable().optional(),
    name,
    emoji: emoji.optional().default(null),
    amount,
    unit,
    unitLabel: unitLabel.optional().default(null),
    unitKind: unitKind.optional(),
    per: nutrients.nullable().optional(),
  })
  .refine((item) => !item.per || plausiblePer(item.unit, item.per), "implausible_values");

export const mealSchema = z.object({
  name,
  emoji: emoji.optional().default(null),
  /** How many portions the items make together. */
  portions: z.number().gt(0).max(1000).optional().default(1),
  favorite: z.boolean().optional(),
  items: z.array(mealItem).min(1).max(60),
  // No defaults: an app from before recipes replaces a meal without sending these, and must not clear them.
  kind: z.enum(["meal", "recipe"]).optional(),
  instructions: z
    .string()
    .trim()
    .max(10_000)
    .transform((value) => value || null)
    .nullable()
    .optional(),
  /** Cooked weight in grams. */
  finalWeight: z.number().gt(0).max(100_000).nullable().optional(),
  slot: meal.nullable().optional(),
});
export const mealPatchSchema = z.object({ favorite: z.boolean() });
/** `grams` wins over `portions`. */
export const mealLogSchema = z.object({ day, meal, portions: z.number().gt(0).max(1000).optional().default(1), grams: amount.optional() });
export const duplicateSchema = z.object({ name: name.optional() });

/** Past days get a midday time: only today's entries carry the real time. */
export const eatenAtFor = (value: string) => (value === today() ? new Date() : new Date(`${value}T12:00:00Z`));

export const foodSchema = foodFields.refine((food) => plausiblePer(food.unit, food), "implausible_values");

/** A partial edit; the route checks the merged food is still plausible. */
export const foodPatchSchema = foodFields
  // Without the defaults of a new food: they would clear the emoji and unit name when only a star is sent.
  .extend({ emoji: emoji.optional(), unitLabel: unitLabel.optional() })
  .partial().refine((patch) => Object.keys(patch).length > 0, "empty");

const goal = (max: number) => z.number().int().min(1).max(max).nullable();
export const goalsSchema = z.object({ calories: goal(20000), protein: goal(1000), carbs: goal(2000), fat: goal(1000) });

export const badRequest = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T> | Response> {
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  return parsed.success ? parsed.data : badRequest("invalid_body");
}

/** The day the screen is showing (from ?day=), defaulting to today. */
export function dayParam(request: Request): string | null {
  const value = new URL(request.url).searchParams.get("day");
  if (value === null) return today();
  return isDay(value) ? value : null;
}

export async function dayResponse(userId: string, dayValue: string, status = 200): Promise<Response> {
  return NextResponse.json(await getNutritionDay(getDb(), userId, dayValue, today()), { status });
}
