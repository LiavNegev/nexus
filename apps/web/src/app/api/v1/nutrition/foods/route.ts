import { createFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayParam, dayResponse, foodSchema, parseBody } from "@/lib/nutrition-api";
import { withUser } from "@/lib/session";

/** Saves a food to "my foods". */
export function POST(request: Request) {
  return withUser(async (user) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    const body = await parseBody(request, foodSchema);
    if (body instanceof Response) return body;
    await createFood(getDb(), user.id, body);
    return dayResponse(user.id, day, 201);
  });
}
