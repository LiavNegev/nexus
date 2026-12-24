import { listMeals, saveMeal } from "@panel/core/nutrition-meals";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { badRequest, mealSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** The user's saved meals and recipes, favorites first. */
export function GET(request: Request) {
  return withModule(request, "nutrition", "view", async ({ access }) => NextResponse.json({ meals: await listMeals(getDb(), access.ownerId) }));
}

export function POST(request: Request) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const body = await parseBody(request, mealSchema);
    if (body instanceof Response) return body;
    const saved = await saveMeal(getDb(), access.ownerId, body);
    if (typeof saved === "string") return badRequest(saved, saved === "unknown_food" ? 404 : 400);
    return NextResponse.json({ id: saved.id, meals: await listMeals(getDb(), access.ownerId) }, { status: 201 });
  });
}
