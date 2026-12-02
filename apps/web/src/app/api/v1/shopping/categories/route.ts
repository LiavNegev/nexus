import { createCategory, reorderCategories } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { categoryNameSchema, categoryOrderSchema, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withModule } from "@/lib/session";

export function POST(request: Request) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    const body = await parseBody(request, categoryNameSchema);
    if (body instanceof Response) return body;
    await createCategory(getDb(), access.ownerId, body.name);
    return shoppingResponse(access.ownerId);
  });
}

/** Saves the order of the store sections. */
export function PUT(request: Request) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    const body = await parseBody(request, categoryOrderSchema);
    if (body instanceof Response) return body;
    await reorderCategories(getDb(), access.ownerId, body.order);
    return shoppingResponse(access.ownerId);
  });
}
