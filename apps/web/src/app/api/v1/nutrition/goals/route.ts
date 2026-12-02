import { setGoals } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayParam, dayResponse, goalsSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** Sets the daily targets (null clears one). */
export function PUT(request: Request) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    const body = await parseBody(request, goalsSchema);
    if (body instanceof Response) return body;
    await setGoals(getDb(), access.ownerId, body);
    return dayResponse(access.ownerId, day);
  });
}
