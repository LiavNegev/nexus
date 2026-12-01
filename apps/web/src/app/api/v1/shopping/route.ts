import { ensureDefaultCategories } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { getLocale } from "next-intl/server";
import { shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => {
    await ensureDefaultCategories(getDb(), user.id, await getLocale());
    return shoppingResponse(user.id);
  });
}
