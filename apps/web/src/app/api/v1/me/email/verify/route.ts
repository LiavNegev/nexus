import { applyEmailChange } from "@panel/core/email-change";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { LIMITS } from "@panel/core/rate-limit";
import { audit, rateLimited } from "@/lib/http";
import { publicOrigin } from "@/lib/public-origin";

/**
 * Public by contract: the single-use token from the e-mail is the credential, so no session
 * is needed (the link may be opened on another device). Wrong, used and expired tokens all
 * land on the same ?email=invalid page.
 */
export async function GET(request: Request) {
  const limited = rateLimited(request, "invite", LIMITS.invite);
  if (limited) return limited;
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const result = await applyEmailChange(getDb(), token);
  const target = new URL(`/settings?email=${result.ok ? "changed" : "invalid"}`, publicOrigin(request));
  if (result.ok) await audit(request, result.userId, "user.email_change", `user:${result.userId}`, { from: result.previousEmail, to: result.email, verified: true });
  return NextResponse.redirect(target, 303);
}
