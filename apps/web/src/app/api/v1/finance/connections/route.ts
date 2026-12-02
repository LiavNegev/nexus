import { isProviderId, validateCredentials } from "@panel/core/finance";
import { createConnection } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFinanceState } from "@/lib/finance-api";
import { audit } from "@/lib/http";
import { withModule } from "@/lib/session";

const bodySchema = z.object({
  provider: z.string(),
  label: z.string().trim().min(1).max(60),
  credentials: z.record(z.string(), z.unknown()),
});

/** Adds a login. Credentials are encrypted before they are stored and are never returned. */
export function POST(request: Request) {
  return withModule(request, "finance", "owner", async ({ access, user }) => {
    const body = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!body.success || !isProviderId(body.data.provider)) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const credentials = validateCredentials(body.data.provider, body.data.credentials);
    if (!credentials) return NextResponse.json({ error: "invalid_credentials_shape" }, { status: 400 });
    await createConnection(getDb(), access.ownerId, { provider: body.data.provider, label: body.data.label, credentials });
    await audit(request, user.id, "finance.connection_create", `finance:${access.instanceId}`, { provider: body.data.provider });
    return NextResponse.json(await getFinanceState(access.ownerId));
  });
}
