import { createHash } from "node:crypto";
import { createLoginChallenge } from "@panel/core/mobile-auth";
import { getLimiter, LIMITS } from "@panel/core/rate-limit";
import { getDb, schema } from "@panel/db";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { internalError, jsonError, rateLimited } from "@/lib/http";
import { auditSafe, issueMobileSession, noStore, tokenResponse } from "@/lib/mobile-session";

const bodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
  client_id: z.literal("nexus-android"),
}).strict();

/** A hash to verify against when the e-mail is unknown, so a miss costs as much time as a wrong password. */
let dummyHash: Promise<string> | undefined;

/**
 * Public by contract: e-mail + password are the credentials (ADR-025). A wrong e-mail and a
 * wrong password give the same 401 and take about the same time.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "mobile-login", LIMITS.mobileLogin);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return jsonError("invalid_request", 400);
  const email = parsed.data.email.toLowerCase();
  const emailKey = createHash("sha256").update(email).digest("hex").slice(0, 16);

  // Also per e-mail, so guessing one account from many addresses is slowed too.
  const perEmail = getLimiter("mobile-login-email", LIMITS.mobileLoginEmail).hit(emailKey);
  if (!perEmail.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(perEmail.retryAfterSec) } });

  try {
    const db = getDb();
    const { password: passwords } = await getAuth().$context;
    const [found] = await db.select({ id: schema.user.id, twoFactorEnabled: schema.user.twoFactorEnabled }).from(schema.user).where(eq(schema.user.email, email));
    const [credential] = found
      ? await db.select({ password: schema.account.password }).from(schema.account).where(and(eq(schema.account.userId, found.id), eq(schema.account.providerId, "credential")))
      : [];
    const hash = credential?.password ?? (await (dummyHash ??= passwords.hash("nexus-dummy-password")));
    const valid = await passwords.verify({ hash, password: parsed.data.password });

    if (!found || !credential?.password || !valid) {
      await auditSafe(request, found?.id ?? null, "auth.mobile_login_failed", found ? `user:${found.id}` : `email:${emailKey}`);
      return jsonError("invalid_credentials", 401);
    }

    if (found.twoFactorEnabled) {
      const challenge = await createLoginChallenge(db, found.id);
      await auditSafe(request, found.id, "auth.two_factor_challenge", `user:${found.id}`, { method: "mobile" });
      return NextResponse.json({ two_factor_required: true, challenge }, { headers: noStore });
    }

    const issued = await issueMobileSession(request, found.id);
    if (!issued) return jsonError("invalid_credentials", 401);
    await auditSafe(request, found.id, "auth.mobile_login", `user:${found.id}`);
    return tokenResponse(issued, { two_factor_required: false });
  } catch (error) {
    console.error("Mobile login failed:", error instanceof Error ? error.message : "unknown error");
    return internalError();
  }
}
