import { duplicateMeal, listMeals } from "@panel/core/nutrition-meals";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, duplicateSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

/** Copies a saved meal, under `name` when given. */
export function POST(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("not_found", 404);
    const body = await parseBody(request, duplicateSchema);
    if (body instanceof Response) return body;
    const copy = await duplicateMeal(getDb(), access.ownerId, id.data, body.name);
    if (!copy) return badRequest("not_found", 404);
    return NextResponse.json({ id: copy, meals: await listMeals(getDb(), access.ownerId) }, { status: 201 });
  });
}
