import { getBaseFood } from "@panel/core/nutrition-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest } from "@/lib/nutrition-api";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

/** One food of the shared database with its servings. */
export function GET(request: Request, { params }: Context) {
  return withModule(request, "nutrition", "view", async () => {
    const id = z.uuid().safeParse((await params).id);
    const food = id.success ? await getBaseFood(getDb(), id.data) : null;
    return food ? NextResponse.json(food) : badRequest("not_found", 404);
  });
}
