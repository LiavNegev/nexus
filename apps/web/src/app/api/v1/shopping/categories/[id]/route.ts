import { deleteCategory, updateCategory } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, categoryPatchSchema, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

/** Renames a section and/or sets its emoji (null = automatic). */
export function PATCH(request: Request, { params }: Context) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    const body = await parseBody(request, categoryPatchSchema);
    if (body instanceof Response) return body;
    await updateCategory(getDb(), user.id, id.data, body);
    return shoppingResponse(user.id);
  });
}

/** Deletes a section. Its items stay in the catalog without a section. */
export function DELETE(_request: Request, { params }: Context) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    await deleteCategory(getDb(), user.id, id.data);
    return shoppingResponse(user.id);
  });
}
