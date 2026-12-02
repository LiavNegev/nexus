import { checkInvite } from "@panel/core/invites";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { LIMITS } from "@panel/core/rate-limit";
import { notFoundResponse, rateLimited } from "@/lib/http";

/** Public by contract: the token itself is the credential. Unknown, used and expired look the same. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limited = rateLimited(request, "invite", LIMITS.invite);
  if (limited) return limited;
  const { token } = await params;
  if (token.length < 20 || token.length > 200) return notFoundResponse();
  const invite = await checkInvite(getDb(), token);
  return invite ? NextResponse.json({ valid: true, ...invite }) : notFoundResponse();
}
