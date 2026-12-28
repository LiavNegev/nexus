import { SEARCH_PAGE, SEARCH_PAGE_MAX, searchFoods } from "@panel/core/nutrition-search";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

const params = z.object({
  q: z.string().max(100).default(""),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  include: z.enum(["meals"]).optional(),
  limit: z.coerce.number().int().min(1).max(SEARCH_PAGE_MAX).default(SEARCH_PAGE),
});

/** One page of foods whose Hebrew or English name, brand or barcode holds every word of `q`. */
export function GET(request: Request) {
  return withModule(request, "nutrition", "view", async ({ access }) => {
    const query = new URL(request.url).searchParams;
    const parsed = params.safeParse({ q: query.get("q") ?? undefined, offset: query.get("offset") ?? undefined, limit: query.get("limit") ?? undefined, include: query.get("include") ?? undefined });
    if (!parsed.success) return badRequest("invalid_request");
    return NextResponse.json(await searchFoods(getDb(), access.ownerId, parsed.data.q, parsed.data.offset, parsed.data.limit, parsed.data.include === "meals"));
  });
}
