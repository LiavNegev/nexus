import { updateRoomOverride } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, haFailure, notFound } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

const patchSchema = z.strictObject({
  name: z.string().max(80).nullable().optional(),
  sortOrder: z.number().int().optional(),
  hidden: z.boolean().optional(),
});

export function PATCH(request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  return withModule(request, "smartHome", "edit", async ({ access }) => {
    const { roomId } = await params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success || roomId.length > 200) return badRequest();
    try {
      const room = await updateRoomOverride(getDb(), access.ownerId, access.access, roomId, parsed.data);
      return room ? NextResponse.json(room) : notFound();
    } catch (error) {
      return haFailure(error);
    }
  });
}
