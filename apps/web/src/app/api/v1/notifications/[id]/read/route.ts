import { markRead } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/session";

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return NextResponse.json({ error: "invalid_id" }, { status: 400 });
    await markRead(getDb(), user.id, id.data);
    return NextResponse.json({ ok: true });
  });
}
