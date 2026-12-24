import { duplicateFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, dayParam, dayResponse, duplicateSchema, parseBody } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

/** Copies a saved food, under `name` when given. */
export function POST(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    const day = dayParam(request);
    if (!id.success || !day) return badRequest("invalid_request");
    const body = await parseBody(request, duplicateSchema);
    if (body instanceof Response) return body;
    if (!(await duplicateFood(getDb(), access.ownerId, id.data, body.name))) return badRequest("not_found", 404);
    return dayResponse(access.ownerId, day, 201);
  });
}
