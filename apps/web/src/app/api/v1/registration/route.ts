import { getRegistrationMode } from "@panel/core/registration";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";

/** Public by contract: the sign-in page needs to know whether to offer "Create account". Reveals only the mode. */
export async function GET() {
  return NextResponse.json({ mode: await getRegistrationMode(getDb()) });
}
