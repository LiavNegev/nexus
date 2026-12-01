import { setGoals } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayParam, dayResponse, goalsSchema, parseBody } from "@/lib/nutrition-api";
import { withUser } from "@/lib/session";

/** Sets the daily targets (null clears one). */
export function PUT(request: Request) {
  return withUser(async (user) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    const body = await parseBody(request, goalsSchema);
    if (body instanceof Response) return body;
    await setGoals(getDb(), user.id, body);
    return dayResponse(user.id, day);
  });
}
