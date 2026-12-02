import { NextResponse } from "next/server";
import { getFinanceState } from "@/lib/finance-api";
import { withModule } from "@/lib/session";

export function GET(request: Request) {
  return withModule(request, "finance", "view", async ({ access }) => NextResponse.json(await getFinanceState(access.ownerId)));
}
