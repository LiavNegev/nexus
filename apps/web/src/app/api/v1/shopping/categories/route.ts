import { createCategory, reorderCategories } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { categoryNameSchema, categoryOrderSchema, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

export function POST(request: Request) {
  return withUser(async (user) => {
    const body = await parseBody(request, categoryNameSchema);
    if (body instanceof Response) return body;
    await createCategory(getDb(), user.id, body.name);
    return shoppingResponse(user.id);
  });
}

/** Saves the order of the store sections. */
export function PUT(request: Request) {
  return withUser(async (user) => {
    const body = await parseBody(request, categoryOrderSchema);
    if (body instanceof Response) return body;
    await reorderCategories(getDb(), user.id, body.order);
    return shoppingResponse(user.id);
  });
}
