import { discoverForOwner } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "printer", "owner", async ({ access }) => {
    try {
      return NextResponse.json({ printers: await discoverForOwner(getDb(), access.ownerId) });
    } catch (error) {
      return haFailure(error);
    }
  });
}
