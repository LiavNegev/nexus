import { findBarcode } from "@panel/core/nutrition-search";
import { LIMITS } from "@panel/core/rate-limit";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { rateLimited } from "@/lib/http";
import { badRequest } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ code: string }> };

/** The food behind a scanned barcode: here first, then Open Food Facts (one request per scan). */
export function GET(request: Request, { params }: Context) {
  // "edit": a product found outside is saved in the shared database.
  return withModule(request, "nutrition", "edit", async ({ access }) => {
    const limited = rateLimited(request, "nutrition-barcode", LIMITS.barcodeLookup);
    if (limited) return limited;
    const result = await findBarcode(getDb(), access.ownerId, (await params).code);
    return result ? NextResponse.json(result) : badRequest("invalid_barcode");
  });
}
