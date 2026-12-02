import { badRequest, dayParam, dayResponse } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** One day: what was eaten, totals, goals, saved foods and recent foods. */
export function GET(request: Request) {
  return withModule(request, "nutrition", "view", async ({ access }) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    return dayResponse(access.ownerId, day);
  });
}
