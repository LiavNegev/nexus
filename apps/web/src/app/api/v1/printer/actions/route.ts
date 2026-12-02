import { runPrinterAction } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

const bodySchema = z.strictObject({ action: z.enum(["pause", "resume", "stop"]) });

export function POST(request: Request) {
  return withModule(request, "printer", "edit", async ({ access }) => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return badRequest();
    try {
      const result = await runPrinterAction(getDb(), access.ownerId, parsed.data.action);
      return result.ok ? NextResponse.json(result.status) : NextResponse.json({ error: result.error }, { status: 409 });
    } catch (error) {
      return haFailure(error);
    }
  });
}
