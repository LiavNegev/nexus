import { validateHaUrl } from "@panel/core/home-assistant/client";
import { deleteConnection, getConnection, saveConnection } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import { z } from "zod";
import { audit } from "@/lib/http";
import { resetHub } from "@/lib/ha-hub";
import { badRequest, haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";
import { NextResponse } from "next/server";

const inputSchema = z.strictObject({
  url: z.string().max(300).refine((v) => validateHaUrl(v).ok, "invalid_url"),
  token: z.string().min(20).max(1000),
});

export function GET(request: Request) {
  return withModule(request, "smartHome", "view", async ({ access }) =>
    NextResponse.json(await getConnection(getDb(), access.ownerId, { check: true })),
  );
}

export function PUT(request: Request) {
  return withModule(request, "smartHome", "owner", async ({ access, user }) => {
    const parsed = inputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return badRequest(parsed.error.issues.some((i) => i.message === "invalid_url") ? "invalid_url" : "invalid_body");
    try {
      const result = await saveConnection(getDb(), access.ownerId, parsed.data);
      if (!result.ok) return badRequest(result.error);
      resetHub(access.instanceId);
      await audit(request, user.id, "smart_home.connection_save", `smart-home:${access.instanceId}`);
      return NextResponse.json(result.connection);
    } catch (error) {
      return haFailure(error);
    }
  });
}

export function DELETE(request: Request) {
  return withModule(request, "smartHome", "owner", async ({ access, user }) => {
    await deleteConnection(getDb(), access.ownerId);
    resetHub(access.instanceId);
    await audit(request, user.id, "smart_home.connection_delete", `smart-home:${access.instanceId}`);
    return new Response(null, { status: 204 });
  });
}
