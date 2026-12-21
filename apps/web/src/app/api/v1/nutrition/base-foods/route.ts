import { listBaseFoods } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withModule } from "@/lib/session";

/**
 * The shared food database: every base food with its values per 100 g and its servings,
 * names in Hebrew and English. The same for every user; it only changes when the seed runs.
 */
export function GET(request: Request) {
  return withModule(request, "nutrition", "view", async () => {
    const foods = await listBaseFoods(getDb());
    return NextResponse.json({ foods }, { headers: { "cache-control": "private, max-age=300" } });
  });
}
