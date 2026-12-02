import { listVersions } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { withUser } from "@/lib/session";
import { spaceError } from "@/lib/spaces-http";

export function GET(_request: Request, { params }: { params: Promise<{ spaceId: string }> }) {
  return withUser(async (user) => {
    const versions = await listVersions(getDb(), user.id, (await params).spaceId);
    return versions ? NextResponse.json({ versions }) : spaceError("not_found");
  });
}
