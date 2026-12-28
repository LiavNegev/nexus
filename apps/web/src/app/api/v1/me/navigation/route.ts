import { getNavPrefs, saveNavPrefs } from "@panel/core/preferences-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { readJson } from "@/lib/http";
import { navigationSchema, navigationView } from "@/lib/preferences-api";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json(navigationView(user, await getNavPrefs(getDb(), user.id))));
}

export function PUT(request: Request) {
  return withUser(async (user) => {
    const body = await readJson(request, navigationSchema);
    if (body instanceof Response) return body;
    return NextResponse.json(navigationView(user, await saveNavPrefs(getDb(), user.id, body)));
  });
}
