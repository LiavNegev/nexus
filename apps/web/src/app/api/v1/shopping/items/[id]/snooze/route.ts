import { snoozeItem } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { badRequest, shoppingResponse } from "@/lib/shopping-api";
import { withModule } from "@/lib/session";

/** "I still have it": postpones the reminder for this item. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return badRequest("invalid_id");
    if (!(await snoozeItem(getDb(), access.ownerId, id.data))) return badRequest("not_found", 404);
    return shoppingResponse(access.ownerId);
  });
}
