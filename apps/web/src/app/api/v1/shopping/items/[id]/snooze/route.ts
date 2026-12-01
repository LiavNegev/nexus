import { snoozeItem } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

/** "I still have it": postpones the reminder for this item. */
export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    if (!(await snoozeItem(getDb(), user.id, id.data))) return badRequest("not_found", 404);
    return shoppingResponse(user.id);
  });
}
