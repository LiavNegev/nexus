import { createFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { badRequest, dayParam, dayResponse, foodSchema, legacyUnitLabel, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

/** Saves a food to "my foods". */
export function POST(request: Request) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const day = dayParam(request);
    if (!day) return badRequest("invalid_day");
    const body = await parseBody(request, foodSchema);
    if (body instanceof Response) return body;
    await createFood(getDb(), access.ownerId, { ...body, unitLabel: legacyUnitLabel(body.unitKind, body.unitLabel) });
    return dayResponse(access.ownerId, day, 201);
  });
}
