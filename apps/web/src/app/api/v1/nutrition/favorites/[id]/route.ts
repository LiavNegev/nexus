import { setFavorite } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, dayParam, dayResponse } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

function handler(on: boolean) {
  return (request: Request, { params }: Context) =>
    withModule(request, "nutrition", "edit", async ({ access }) => {
      const id = z.uuid().safeParse((await params).id);
      const day = dayParam(request);
      if (!id.success || !day) return badRequest("invalid_request");
      if (!(await setFavorite(getDb(), access.ownerId, id.data, on))) return badRequest("not_found", 404);
      return dayResponse(access.ownerId, day);
    });
}

/** Stars a food of the shared database. The user's own foods use PATCH /foods/{id} {favorite}. */
export const PUT = handler(true);
export const DELETE = handler(false);
