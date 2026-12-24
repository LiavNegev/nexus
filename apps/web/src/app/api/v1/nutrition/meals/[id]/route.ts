import { deleteMeal, listMeals, saveMeal, setMealFavorite } from "@panel/core/nutrition-meals";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, mealPatchSchema, mealSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const answer = async (ownerId: string) => NextResponse.json({ meals: await listMeals(getDb(), ownerId) });

/** Replaces a saved meal: name, portions and all items. Entries already logged keep their numbers. */
export function PUT(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("not_found", 404);
    const body = await parseBody(request, mealSchema);
    if (body instanceof Response) return body;
    const saved = await saveMeal(getDb(), access.ownerId, body, id.data);
    if (typeof saved === "string") return badRequest(saved, saved === "unknown_food" || saved === "not_found" ? 404 : 400);
    return answer(access.ownerId);
  });
}

/** Stars or unstars it. */
export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("not_found", 404);
    const body = await parseBody(request, mealPatchSchema);
    if (body instanceof Response) return body;
    if (!(await setMealFavorite(getDb(), access.ownerId, id.data, body.favorite))) return badRequest("not_found", 404);
    return answer(access.ownerId);
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success || !(await deleteMeal(getDb(), access.ownerId, id.data))) return badRequest("not_found", 404);
    return answer(access.ownerId);
  });
}
