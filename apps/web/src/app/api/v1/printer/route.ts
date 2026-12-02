import { getPrinterStatus } from "@panel/core/printer/store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { haFailure } from "@/lib/ha-http";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "printer", "view", async ({ access }) => {
    try {
      return NextResponse.json(await getPrinterStatus(getDb(), access.ownerId));
    } catch (error) {
      return haFailure(error);
    }
  });
}
