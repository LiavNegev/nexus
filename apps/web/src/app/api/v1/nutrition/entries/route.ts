import { baseFoodLog, modeOfUnit, perInUnit, unitFitsMode } from "@panel/core/nutrition";
import { getBuiltinFood } from "@panel/core/nutrition-foods";
import { addEntry, createFood, getBaseFood, ownsFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayResponse, eatenAtFor, entryCreateSchema, legacyUnitLabel, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** Logs something eaten. Answers with the entry's day. */
export function POST(request: Request) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const body = await parseBody(request, entryCreateSchema);
    if (body instanceof Response) return body;
    const db = getDb();

    // A saved, base or built-in food brings its own values; typed values are for free entries.
    // One exception: a saved food's unit can change after it was logged ("33 g" becomes "1 scoop"),
    // while the recent list still offers it the old way. The food's values do not fit that unit, so
    // the ones the screen showed (sent in `per`, already checked as plausible) are logged.
    let per = body.per;
    let foodId = body.foodId ?? null;
    let builtinKey = body.builtinKey ?? null;
    let emoji = body.emoji;
    let unitLabel = body.unit === "unit" ? body.unitLabel : null;
    const mode = body.mode ?? modeOfUnit(body.unit);
    if (!unitFitsMode(body.unit, mode)) return badRequest("unit_mismatch");
    const baseFoodId = foodId ? null : (body.baseFoodId ?? null);
    let servingKey: string | null = null;
    let servingGrams: number | null = null;
    let unitKind = body.unit === "unit" ? (body.unitKind ?? null) : null;
    if (baseFoodId) {
      const food = await getBaseFood(db, baseFoodId);
      if (!food) return badRequest("unknown_food", 404);
      const log = baseFoodLog(food, mode, body.amount, body.servingKey);
      if (!log) return badRequest("unknown_serving");
      if (log.unit !== body.unit) return badRequest("unit_mismatch");
      per = log.per;
      builtinKey = null;
      emoji = body.emoji ?? food.emoji;
      servingKey = log.serving?.key ?? null;
      servingGrams = log.serving?.grams ?? null;
      unitKind = null;
      // The label shown by apps that do not know base foods; newer ones show it in their own language.
      if (log.serving) unitLabel = body.unitLabel ?? log.serving.labelHe;
    } else if (foodId) {
      const food = await ownsFood(db, access.ownerId, foodId);
      if (!food) return badRequest("unknown_food", 404);
      // Same unit, or units and weight converted through the food's own weight per unit.
      per = perInUnit(food, food.unit, food.unitWeight, body.unit) ?? per;
      builtinKey = null;
      if (food.unit === body.unit || food.unitWeight) {
        // Kept for weight entries too, so one can later be switched to units.
        servingGrams = food.unitWeight;
        if (body.unit === "unit") {
          unitKind = food.unitKind;
          unitLabel = body.unitLabel ?? legacyUnitLabel(food.unitKind, food.unitLabel);
        }
      }
    } else if (builtinKey) {
      const food = getBuiltinFood(builtinKey);
      if (!food) return badRequest("unknown_food", 404);
      if (food.unit === body.unit) per = food;
      emoji = body.emoji ?? food.emoji;
    }
    // A typed food's weight per unit: with it the entry can later be switched to grams.
    if (!foodId && !baseFoodId && !builtinKey) servingGrams = body.unitWeight ?? null;
    if (body.saveFood && !foodId && !baseFoodId) {
      foodId = await createFood(db, access.ownerId, {
        name: body.name,
        emoji,
        unit: body.unit,
        unitLabel: legacyUnitLabel(unitKind, body.unitLabel),
        unitKind,
        unitWeight: body.unitWeight ?? null,
        barcode: body.barcode ?? null,
        serving: body.amount,
        calories: per.calories,
        protein: per.protein,
        carbs: per.carbs,
        fat: per.fat,
      });
      builtinKey = null;
    }

    unitLabel = body.unit === "unit" ? legacyUnitLabel(unitKind, unitLabel) : null;
    await addEntry(db, access.ownerId, {
      day: body.day,
      meal: body.meal,
      eatenAt: eatenAtFor(body.day),
      name: body.name,
      emoji,
      amount: body.amount,
      unit: body.unit,
      unitLabel,
      per: { calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat },
      foodId,
      builtinKey,
      logMode: mode,
      baseFoodId,
      servingKey,
      servingGrams,
      unitKind,
    });
    return dayResponse(access.ownerId, body.day, 201);
  });
}
