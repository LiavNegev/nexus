import { createHash, randomBytes } from "node:crypto";
import { and, eq, like, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { isUniqueViolation } from "./account-settings";

/**
 * Changing the sign-in e-mail with a verification link (ADR-021), used when SMTP is set up.
 *
 * The pending change lives in better-auth's `verification` table: identifier
 * `email-change:<userId>` (so a new request replaces the old one), value
 * `<sha256 of the token>|<new e-mail>`. Only the hash is stored, so a database leak does
 * not leak working links. The token is consumed with one DELETE ... RETURNING, so two
 * simultaneous clicks cannot both apply it.
 */

export const EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;
const { verification, user } = schema;

export const emailChangeIdentifier = (userId: string) => `email-change:${userId}`;

export function hashEmailToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates (or replaces) the user's pending change and returns the one-time token to put in the link. */
export async function createEmailChange(db: Database, input: { userId: string; email: string; now?: Date }): Promise<{ token: string }> {
  const token = randomBytes(32).toString("base64url");
  const now = input.now ?? new Date();
  await db.transaction(async (tx) => {
    await tx.delete(verification).where(eq(verification.identifier, emailChangeIdentifier(input.userId)));
    await tx.insert(verification).values({
      id: randomUUID(),
      identifier: emailChangeIdentifier(input.userId),
      value: `${hashEmailToken(token)}|${input.email.trim().toLowerCase()}`,
      expiresAt: new Date(now.getTime() + EMAIL_CHANGE_TTL_MS),
    });
  });
  return { token };
}

/** Drops the pending change (used when the mail could not be sent). */
export async function cancelEmailChange(db: Database, userId: string): Promise<void> {
  await db.delete(verification).where(eq(verification.identifier, emailChangeIdentifier(userId)));
}

export type EmailChangeResult = { ok: true; userId: string; email: string; previousEmail: string } | { ok: false; error: "invalid" | "email_taken" };

/**
 * Consumes the token and applies the change. The token is burned even when the change then
 * fails (address taken meanwhile): the person has to ask again. Opening the link proves the
 * person owns the new address, so emailVerified becomes true.
 */
export async function applyEmailChange(db: Database, token: string, now: Date = new Date()): Promise<EmailChangeResult> {
  if (token.length < 20 || token.length > 200) return { ok: false, error: "invalid" };
  const [claimed] = await db
    .delete(verification)
    .where(and(like(verification.identifier, "email-change:%"), like(verification.value, `${hashEmailToken(token)}|%`)))
    .returning();
  if (!claimed || claimed.expiresAt.getTime() <= now.getTime()) return { ok: false, error: "invalid" };
  const userId = claimed.identifier.slice("email-change:".length);
  const email = claimed.value.slice(claimed.value.indexOf("|") + 1);
  try {
    const [before] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
    if (!before) return { ok: false, error: "invalid" };
    const updated = await db
      .update(user)
      .set({ email, emailVerified: true, updatedAt: new Date() })
      .where(and(eq(user.id, userId), sql`not exists (select 1 from "user" other where lower(other.email) = ${email} and other.id <> ${userId})`))
      .returning({ id: user.id });
    if (updated.length === 0) return { ok: false, error: "email_taken" };
    return { ok: true, userId, email, previousEmail: before.email };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "email_taken" };
    throw error;
  }
}

/**
 * Without SMTP the change applies at once. emailVerified goes back to false: nobody has proved
 * the new address, and the panel does not rely on that flag for anything but Google linking.
 */
export async function setEmailDirectly(db: Database, userId: string, email: string): Promise<{ ok: true; previousEmail: string } | { ok: false; error: "email_taken" | "not_found" }> {
  const next = email.trim().toLowerCase();
  const [before] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  if (!before) return { ok: false, error: "not_found" };
  try {
    const updated = await db
      .update(user)
      .set({ email: next, emailVerified: false, updatedAt: new Date() })
      .where(and(eq(user.id, userId), sql`not exists (select 1 from "user" other where lower(other.email) = ${next} and other.id <> ${userId})`))
      .returning({ id: user.id });
    if (updated.length === 0) return { ok: false, error: "email_taken" };
    return { ok: true, previousEmail: before.email };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "email_taken" };
    throw error;
  }
}
