import { loadWidgetsData } from "@panel/core/spaces/widgets";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/session";
import { parse } from "@/lib/spaces-http";

// Deliberately loose: an unknown block type must come back as `unsupported`, not a 400, so a
// layout written by a newer client still loads. The loaders read their config defensively.
const bodySchema = z.strictObject({
  blocks: z
    .array(
      z.looseObject({
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
        type: z.string().max(60),
        source: z.looseObject({ instanceId: z.string().max(60) }).optional(),
        config: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .max(60),
});

export function POST(request: Request) {
  return withUser(async (user) => {
    const body = await parse(request, bodySchema);
    if (body instanceof Response) return body;
    const blocks = body.blocks.map((b) => ({ ...b, grid: { x: 0, y: 0, w: 1, h: 1 } }));
    return NextResponse.json({ data: await loadWidgetsData(getDb(), user, blocks) });
  });
}
