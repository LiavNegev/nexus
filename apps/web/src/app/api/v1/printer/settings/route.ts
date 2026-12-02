import { savePrinterSettings } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

const bodySchema = z.strictObject({ entityPrefix: z.string().regex(/^[a-z0-9_]{1,80}$/) });

export function PUT(request: Request) {
  return withModule(request, "printer", "owner", async ({ access }) => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return badRequest();
    try {
      const result = await savePrinterSettings(getDb(), access.ownerId, parsed.data.entityPrefix);
      return result.ok ? NextResponse.json(result.status) : badRequest(result.error);
    } catch (error) {
      return haFailure(error);
    }
  });
}
