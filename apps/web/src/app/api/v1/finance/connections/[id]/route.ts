import { validateCredentials } from "@panel/core/finance";
import { deleteConnection, listConnections, updateConnection } from "@panel/core/finance-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFinanceState } from "@/lib/finance-api";
import { audit } from "@/lib/http";
import { withModule } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  autoSync: z.boolean().optional(),
  credentials: z.record(z.string(), z.unknown()).optional(),
});

export function PATCH(request: Request, { params }: Context) {
  return withModule(request, "finance", "owner", async ({ access, user }) => {
    const id = z.uuid().safeParse((await params).id);
    const body = patchSchema.safeParse(await request.json().catch(() => undefined));
    if (!id.success || !body.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    const db = getDb();

    let credentials;
    if (body.data.credentials) {
      const connection = (await listConnections(db, access.ownerId)).find((c) => c.id === id.data);
      if (!connection) return NextResponse.json({ error: "not_found" }, { status: 404 });
      credentials = validateCredentials(connection.provider, body.data.credentials);
      if (!credentials) return NextResponse.json({ error: "invalid_credentials_shape" }, { status: 400 });
    }
    const found = await updateConnection(db, access.ownerId, id.data, { label: body.data.label, autoSync: body.data.autoSync, credentials: credentials ?? undefined });
    if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (credentials) await audit(request, user.id, "finance.connection_update", `finance-connection:${id.data}`);
    return NextResponse.json(await getFinanceState(access.ownerId));
  });
}

/** Removes the login together with the accounts and transactions fetched through it. */
export function DELETE(request: Request, { params }: Context) {
  return withModule(request, "finance", "owner", async ({ access, user }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    await deleteConnection(getDb(), access.ownerId, id.data);
    await audit(request, user.id, "finance.connection_delete", `finance-connection:${id.data}`);
    return NextResponse.json(await getFinanceState(access.ownerId));
  });
}
