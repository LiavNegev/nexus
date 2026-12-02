import { createSpace, listSpaces } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";
import { createSchema, parse, spaceError } from "@/lib/spaces-http";

export function GET() {
  return withUser(async (user) => NextResponse.json({ spaces: await listSpaces(getDb(), user.id) }));
}

export function POST(request: Request) {
  return withUser(async (user) => {
    const body = await parse(request, createSchema);
    if (body instanceof Response) return body;
    const result = await createSpace(getDb(), user, body);
    return result.ok ? NextResponse.json(result.space, { status: 201 }) : spaceError(result.error, result.details);
  });
}
