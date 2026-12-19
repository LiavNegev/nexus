import { getDb, schema } from "@panel/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { notFoundResponse } from "@/lib/http";
import { withUser } from "@/lib/session";

/** Only the caller's own rows; anything else (also a malformed id) answers 404. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return notFoundResponse();
    const deleted = await getDb()
      .delete(schema.mobileDevices)
      .where(and(eq(schema.mobileDevices.id, id), eq(schema.mobileDevices.userId, user.id)))
      .returning({ id: schema.mobileDevices.id });
    return deleted.length === 0 ? notFoundResponse() : new Response(null, { status: 204 });
  });
}
