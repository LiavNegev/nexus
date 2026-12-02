import { ensureDefaultCategories } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { getLocale } from "next-intl/server";
import { shoppingResponse } from "@/lib/shopping-api";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "shopping", "view", async ({ access }) => {
    await ensureDefaultCategories(getDb(), access.ownerId, await getLocale());
    return shoppingResponse(access.ownerId);
  });
}
