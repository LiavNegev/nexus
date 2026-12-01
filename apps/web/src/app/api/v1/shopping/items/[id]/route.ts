import { deleteItem, updateItem } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, isUniqueViolation, itemPatchSchema, ownsCategory, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

export function PATCH(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    const body = await parseBody(request, itemPatchSchema);
    if (body instanceof Response) return body;
    if (!(await ownsCategory(user.id, body.categoryId))) return badRequest("unknown_category");
    try {
      if (!(await updateItem(getDb(), user.id, id.data, body))) return badRequest("not_found", 404);
    } catch (error) {
      if (isUniqueViolation(error)) return badRequest("name_taken", 409);
      throw error;
    }
    return shoppingResponse(user.id);
  });
}

export function DELETE(_request: Request, { params }: Context) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    await deleteItem(getDb(), user.id, id.data);
    return shoppingResponse(user.id);
  });
}
