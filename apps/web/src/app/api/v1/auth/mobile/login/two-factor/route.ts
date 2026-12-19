import { consumeLoginChallenge, failLoginAttempt, isTwoFactorLocked, recordTwoFactorFailure, resetTwoFactorFailures, takeLoginAttempt, verifyTotp } from "@panel/core/mobile-auth";
import { LIMITS } from "@panel/core/rate-limit";
import { claimTotpCode } from "@panel/core/two-factor";
import { getDb, schema } from "@panel/db";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { internalError, jsonError, rateLimited } from "@/lib/http";
import { auditSafe, issueMobileSession, tokenResponse } from "@/lib/mobile-session";

const bodySchema = z.object({
  challenge: z.string().min(20).max(200),
  code: z.string().regex(/^[0-9]{6}$/).optional(),
  backup_code: z.string().min(6).max(64).optional(),
}).strict().refine((body) => (body.code === undefined) !== (body.backup_code === undefined), { message: "send code or backup_code" });

/**
 * Public by contract: the challenge from the password step plus a code are the credentials.
 * An attempt is spent before the code is checked, so parallel guesses cannot beat the 5-try limit.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "mobile-two-factor", LIMITS.mobileTwoFactor);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return jsonError("invalid_request", 400);

  try {
    const db = getDb();
    const attempt = await takeLoginAttempt(db, parsed.data.challenge);
    if (!attempt) return jsonError("invalid_challenge", 400);
    const { userId } = attempt;

    if (await isTwoFactorLocked(db, userId)) return jsonError("rate_limited", 429);
    const [row] = await db.select().from(schema.twoFactor).where(and(eq(schema.twoFactor.userId, userId), eq(schema.twoFactor.verified, true)));
    if (!row) {
      await failLoginAttempt(db, { ...attempt, attempt: 99 });
      return jsonError("invalid_challenge", 400);
    }

    const { secretConfig } = await getAuth().$context;
    let ok = false;
    if (parsed.data.code !== undefined) {
      // Replay guard first, as the web flow does (ASVS 2.8.4).
      if (await claimTotpCode(db, userId, parsed.data.code)) ok = verifyTotp(await symmetricDecrypt({ key: secretConfig, data: row.secret }), parsed.data.code);
    } else {
      const codes = JSON.parse(await symmetricDecrypt({ key: secretConfig, data: row.backupCodes })) as unknown;
      const submitted = parsed.data.backup_code!.trim();
      if (Array.isArray(codes) && codes.includes(submitted)) {
        const remaining = codes.filter((c) => c !== submitted);
        // Compare-and-set on the old value: two requests with the same backup code cannot both win.
        const updated = await db
          .update(schema.twoFactor)
          .set({ backupCodes: await symmetricEncrypt({ key: secretConfig, data: JSON.stringify(remaining) }) })
          .where(and(eq(schema.twoFactor.id, row.id), eq(schema.twoFactor.backupCodes, row.backupCodes)))
          .returning({ id: schema.twoFactor.id });
        ok = updated.length === 1;
      }
    }

    const method = parsed.data.code !== undefined ? "totp" : "backup_code";
    if (!ok) {
      await recordTwoFactorFailure(db, userId);
      await failLoginAttempt(db, attempt);
      await auditSafe(request, userId, "auth.mobile_login_failed", `user:${userId}`, { reason: "two_factor", method });
      return jsonError("invalid_code", 401);
    }

    if (!(await consumeLoginChallenge(db, attempt))) return jsonError("invalid_challenge", 400);
    await resetTwoFactorFailures(db, userId);
    const issued = await issueMobileSession(request, userId);
    if (!issued) return jsonError("invalid_challenge", 400);
    await auditSafe(request, userId, "auth.mobile_login", `user:${userId}`, { method: `password+${method}` });
    return tokenResponse(issued);
  } catch (error) {
    console.error("Mobile two-step sign-in failed:", error instanceof Error ? error.message : "unknown error");
    return internalError();
  }
}
