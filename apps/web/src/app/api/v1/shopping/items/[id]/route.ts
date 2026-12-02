import { deleteItem, updateItem } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, isUniqueViolation, itemPatchSchema, ownsCategory, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    const body = await parseBody(request, itemPatchSchema);
    if (body instanceof Response) return body;
    if (!(await ownsCategory(access.ownerId, body.categoryId))) return badRequest("unknown_category");
    try {
      if (!(await updateItem(getDb(), access.ownerId, id.data, body))) return badRequest("not_found", 404);
    } catch (error) {
      if (isUniqueViolation(error)) return badRequest("name_taken", 409);
      throw error;
    }
    return shoppingResponse(access.ownerId);
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    await deleteItem(getDb(), access.ownerId, id.data);
    return shoppingResponse(access.ownerId);
  });
}
