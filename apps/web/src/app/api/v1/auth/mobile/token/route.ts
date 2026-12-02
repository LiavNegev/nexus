import { clientIp, recordAudit } from "@panel/core/audit";
import { consumeMobileCode, verifyPkce } from "@panel/core/mobile-auth";
import { LIMITS } from "@panel/core/rate-limit";
import { getUser } from "@panel/core/users";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { internalError, jsonError, rateLimited } from "@/lib/http";

const bodySchema = z.object({
  grant_type: z.literal("authorization_code"),
  code: z.string().min(20).max(200),
  code_verifier: z.string().min(43).max(128).regex(/^[A-Za-z0-9._~-]+$/),
  client_id: z.literal("nexus-android"),
  redirect_uri: z.literal("nexus://auth"),
}).strict();

/**
 * Public by contract: the one-time code plus the PKCE verifier are the credentials (ADR-008).
 * Wrong verifier, unknown, reused and expired codes all answer 400 invalid_grant; the code is
 * consumed first, so a wrong guess burns it.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "mobile-token", LIMITS.mobileToken);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return jsonError("invalid_request", 400);
  const { code, code_verifier: verifier } = parsed.data;

  try {
    const db = getDb();
    const grant = await consumeMobileCode(db, code);
    if (!grant || !verifyPkce(verifier, grant.codeChallenge)) return jsonError("invalid_grant", 400);
    const user = await getUser(db, grant.userId);
    if (!user) return jsonError("invalid_grant", 400);

    const ip = clientIp(request.headers);
    const { internalAdapter } = await getAuth().$context;
    // The bearer plugin accepts the raw session token and verifies it against the database.
    const session = await internalAdapter.createSession(user.id, false, { userAgent: "Nexus Android", ipAddress: ip ?? "" });
    await recordAudit(db, { actorId: user.id, action: "auth.mobile_token_issued", target: `user:${user.id}`, ip });

    return NextResponse.json({ access_token: session.token, token_type: "Bearer", expires_at: session.expiresAt.toISOString(), user }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Mobile token exchange failed:", error instanceof Error ? error.message : "unknown error");
    return internalError();
  }
}
