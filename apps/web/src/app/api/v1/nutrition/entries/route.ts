import { getBuiltinFood } from "@panel/core/nutrition-foods";
import { addEntry, createFood, ownsFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayResponse, entryCreateSchema, parseBody, today } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** Logs something eaten. Answers with the entry's day. */
export function POST(request: Request) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const body = await parseBody(request, entryCreateSchema);
    if (body instanceof Response) return body;
    const db = getDb();

    // A saved or built-in food brings its own values; typed values are for free entries.
    let per = body.per;
    let foodId = body.foodId ?? null;
    let builtinKey = body.builtinKey ?? null;
    let emoji = body.emoji;
    if (foodId) {
      const food = await ownsFood(db, access.ownerId, foodId);
      if (!food) return badRequest("unknown_food", 404);
      if (food.unit !== body.unit) return badRequest("unit_mismatch");
      per = food;
      builtinKey = null;
    } else if (builtinKey) {
      const food = getBuiltinFood(builtinKey);
      if (!food) return badRequest("unknown_food", 404);
      if (food.unit !== body.unit) return badRequest("unit_mismatch");
      per = food;
      emoji = body.emoji ?? food.emoji;
    }
    if (body.saveFood && !foodId) {
      foodId = await createFood(db, access.ownerId, {
        name: body.name,
        emoji,
        unit: body.unit,
        unitLabel: body.unitLabel,
        serving: body.amount,
        calories: per.calories,
        protein: per.protein,
        carbs: per.carbs,
        fat: per.fat,
      });
      builtinKey = null;
    }

    // Past days get a midday time: only today's entries carry the real time.
    const eatenAt = body.day === today() ? new Date() : new Date(`${body.day}T12:00:00Z`);
    await addEntry(db, access.ownerId, {
      day: body.day,
      meal: body.meal,
      eatenAt,
      name: body.name,
      emoji,
      amount: body.amount,
      unit: body.unit,
      unitLabel: body.unit === "unit" ? body.unitLabel : null,
      per: { calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat },
      foodId,
      builtinKey,
    });
    return dayResponse(access.ownerId, body.day, 201);
  });
}
