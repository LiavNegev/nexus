import "server-only";
import { addDays, FOOD_UNITS, isDay, LOG_MODES, MEALS, todayIn, type Nutrients } from "@panel/core/nutrition";
import { getNutritionDay } from "@panel/core/nutrition-store";
import { isSingleEmoji } from "@panel/core/shopping-emoji";
import { getDb } from "@panel/db";
import type { FoodUnit, LogMode, MealSlot } from "@panel/db/schema";
import { NextResponse } from "next/server";
import { z } from "zod";

export const timeZone = () => process.env.TZ || "Asia/Jerusalem";
export const today = () => todayIn(timeZone());

// No year 0000 and nothing after tomorrow (a little slack for a phone a time zone away).
const day = z.string().refine((value) => isDay(value) && value >= "2000-01-01" && value <= addDays(today(), 1), "invalid_day");
const meal = z.enum(MEALS as [MealSlot, ...MealSlot[]]);
const unit = z.enum(FOOD_UNITS as [FoodUnit, ...FoodUnit[]]);
const emoji = z.string().trim().refine(isSingleEmoji, "not_an_emoji").nullable();
const name = z.string().trim().min(1).max(80);
const unitLabel = z
  .string()
  .trim()
  .max(30)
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
  return per.calories <= 950 && per.protein + per.carbs + per.fat <= 100.5;
}
const amount = z.number().gt(0).max(100000);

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
}).refine((entry) => plausiblePer(entry.unit, entry.per), "implausible_values");

export const entryPatchSchema = z
  .object({ amount: amount.optional(), meal: meal.optional(), day: day.optional() })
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
});

export const foodSchema = foodFields.refine((food) => plausiblePer(food.unit, food), "implausible_values");

/** A partial edit; the route checks the merged food is still plausible. */
export const foodPatchSchema = foodFields.partial().refine((patch) => Object.keys(patch).length > 0, "empty");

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
