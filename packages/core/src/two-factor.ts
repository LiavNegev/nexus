import { lt } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/**
 * How long a used TOTP code is remembered. better-auth accepts the previous, current and next
 * 30-second step, so a code can be valid for up to 90 s; two minutes covers that with margin.
 */
const REMEMBER_MS = 2 * 60 * 1000;

/**
 * Marks a TOTP code as used by this person. Returns false when the same code was already used
 * (a replay), so it is refused even before better-auth checks it (ASVS 2.8.4). The claim is one
 * INSERT ... ON CONFLICT DO NOTHING on (user, code), so two requests racing with the same code
 * cannot both pass. A wrong code is claimed too, which is harmless: it would fail anyway.
 */
export async function claimTotpCode(db: Database, userId: string, code: string, now = new Date()): Promise<boolean> {
  const normalized = code.replace(/\s+/g, "");
  await db.delete(schema.totpUsedCode).where(lt(schema.totpUsedCode.expiresAt, now));
  const inserted = await db
    .insert(schema.totpUsedCode)
    .values({ userId, code: normalized, expiresAt: new Date(now.getTime() + REMEMBER_MS) })
    .onConflictDoNothing()
    .returning({ code: schema.totpUsedCode.code });
  return inserted.length === 1;
}
