import { checkInvite } from "@panel/core/invites";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { notFoundResponse } from "@/lib/http";

/** Public by contract: the token itself is the credential. Unknown, used and expired look the same. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (token.length < 20 || token.length > 200) return notFoundResponse();
  const invite = await checkInvite(getDb(), token);
  return invite ? NextResponse.json({ valid: true, ...invite }) : notFoundResponse();
}
