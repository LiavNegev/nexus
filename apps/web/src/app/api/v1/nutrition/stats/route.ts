import { getNutritionReport } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { badRequest, today } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

const RANGES = new Set([7, 30, 90]);

/** Statistics for the last 7, 30 or 90 days, ending today. */
export function GET(request: Request) {
  return withModule(request, "nutrition", "view", async ({ access }) => {
    const days = Number(new URL(request.url).searchParams.get("days") ?? "7");
    if (!RANGES.has(days)) return badRequest("invalid_range");
    return NextResponse.json(await getNutritionReport(getDb(), access.ownerId, today(), days));
  });
}
