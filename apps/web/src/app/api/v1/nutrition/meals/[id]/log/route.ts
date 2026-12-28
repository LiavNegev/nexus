import { logMeal } from "@panel/core/nutrition-meals";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, dayResponse, eatenAtFor, mealLogSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

/** Logs a saved meal (by grams or portions; one portion unless told otherwise) as one entry. Answers with that day. */
export function POST(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("not_found", 404);
    const body = await parseBody(request, mealLogSchema);
    if (body instanceof Response) return body;
    const result = await logMeal(getDb(), access.ownerId, id.data, { ...body, eatenAt: eatenAtFor(body.day) });
    if (result !== "ok") return badRequest(result, result === "not_found" ? 404 : 400);
    return dayResponse(access.ownerId, body.day, 201);
  });
}
