import { deleteFood, ownsFood, updateFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, dayParam, dayResponse, foodPatchSchema, parseBody, plausiblePer } from "@/lib/nutrition-api";
import { withUser } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const id = z.uuid();

/** Edits a saved food. Past entries keep the values they were logged with. */
export function PATCH(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const foodId = id.safeParse((await params).id);
    const day = dayParam(request);
    if (!foodId.success || !day) return badRequest("invalid_request");
    const body = await parseBody(request, foodPatchSchema);
    if (body instanceof Response) return body;
    const db = getDb();
    const current = await ownsFood(db, user.id, foodId.data);
    if (!current) return badRequest("not_found", 404);
    const patch = body.unit && body.unit !== "unit" ? { ...body, unitLabel: null } : body;
    const merged = { ...current, ...patch };
    if (!plausiblePer(merged.unit, merged)) return badRequest("invalid_body");
    if (!(await updateFood(db, user.id, foodId.data, patch))) return badRequest("not_found", 404);
    return dayResponse(user.id, day);
  });
}

/** Deletes a saved food; entries logged from it stay. */
export function DELETE(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const foodId = id.safeParse((await params).id);
    const day = dayParam(request);
    if (!foodId.success || !day) return badRequest("invalid_request");
    if (!(await deleteFood(getDb(), user.id, foodId.data))) return badRequest("not_found", 404);
    return dayResponse(user.id, day);
  });
}
