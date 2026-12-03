import type { Database } from "@panel/db";
import { israelDay } from "../finance";
import { MEALS } from "../nutrition";
import { getNutritionDay } from "../nutrition-store";
import { emptyBrief, type Brief, type BriefContext } from "./types";

export async function nutritionBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  const today = israelDay(ctx.now);
  const day = await getNutritionDay(db, ctx.ownerId, today, today);
  const goal = day.goals?.calories ?? null;
  const logged = new Set(day.entries.map((e) => e.meal));
  return emptyBrief("nutrition", href, {
    // With a goal the card draws a bar; without one it is just the number.
    figures: [{ key: "calories", value: Math.round(day.totals.calories), unit: "kcal", max: goal }],
    updatedAt: ctx.now.toISOString(),
    detail: { meals: MEALS.filter((m) => logged.has(m)) },
  });
}
