import { deleteSpace, getSpace, saveSpace } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";
import { parse, saveSchema, spaceError } from "@/lib/spaces-http";

type Params = { params: Promise<{ spaceId: string }> };

export function GET(request: Request, { params }: Params) {
  return withUser(async (user) => {
    const raw = new URL(request.url).searchParams.get("version");
    const version = raw === null ? undefined : Number(raw);
    if (version !== undefined && (!Number.isInteger(version) || version < 1)) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const space = await getSpace(getDb(), user.id, (await params).spaceId, version);
    return space ? NextResponse.json(space) : spaceError("not_found");
  });
}

export function PUT(request: Request, { params }: Params) {
  return withUser(async (user) => {
    const body = await parse(request, saveSchema);
    if (body instanceof Response) return body;
    const result = await saveSpace(getDb(), user, (await params).spaceId, body);
    return result.ok ? NextResponse.json(result.space) : spaceError(result.error, result.details);
  });
}

export function DELETE(_request: Request, { params }: Params) {
  return withUser(async (user) => ((await deleteSpace(getDb(), user.id, (await params).spaceId)) ? new Response(null, { status: 204 }) : spaceError("not_found")));
}
