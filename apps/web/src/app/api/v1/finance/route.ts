import { NextResponse } from "next/server";
import { getFinanceState } from "@/lib/finance-api";
import { withUser } from "@/lib/session";

export function GET() {
  return withUser(async (user) => NextResponse.json(await getFinanceState(user.id)));
}
