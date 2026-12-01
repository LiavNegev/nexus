import { addToList } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { badRequest, itemCreateSchema, ownsCategory, parseBody, shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

/** Adds an item to the list, creating it in the catalog if it is new. */
export function POST(request: Request) {
  return withUser(async (user) => {
    const body = await parseBody(request, itemCreateSchema);
    if (body instanceof Response) return body;
    if (!(await ownsCategory(user.id, body.categoryId))) return badRequest("unknown_category");
    await addToList(getDb(), user.id, body);
    return shoppingResponse(user.id);
  });
}
