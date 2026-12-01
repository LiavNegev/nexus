import { badRequest, dayParam, dayResponse } from "@/lib/nutrition-api";
import { withUser } from "@/lib/session";

/** One day: what was eaten, totals, goals, saved foods and recent foods. */
export function GET(request: Request) {
  return withUser(async (user) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    return dayResponse(user.id, day);
  });
}
