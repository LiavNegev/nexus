import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/**
 * Linking Google from the Android app (ADR-025). The app holds a bearer token but the Chrome Custom
 * Tab it opens has no cookie, so the app asks for a one-time hand-off link first. Both records live
 * in better-auth's `verification` table (like the mobile sign-in codes), only as sha256:
 *   mobile-oauth-handoff:<sha256(token)>  value { userId, ownerId }   2 minutes, single use
 *   calendar-oauth-state:<sha256(state)>  value { userId }            10 minutes
 * The state record lets the callback know whose consent this is when the browser has no session.
 */
export const HANDOFF_TTL_MS = 2 * 60_000;
export const OAUTH_STATE_TTL_MS = 10 * 60_000;
const HANDOFF = "mobile-oauth-handoff:";
const STATE = "calendar-oauth-state:";

const hashOf = (value: string) => createHash("sha256").update(value).digest("hex");

async function put(db: Database, identifier: string, value: object, ttl: number, now: Date) {
  await db.delete(schema.verification).where(and(eq(schema.verification.identifier, identifier), lt(schema.verification.expiresAt, now)));
  await db.insert(schema.verification).values({ id: randomUUID(), identifier, value: JSON.stringify(value), expiresAt: new Date(now.getTime() + ttl) });
}

/** Atomic DELETE ... RETURNING, so a link works once even if opened twice at the same moment. */
async function take(db: Database, identifier: string, now: Date): Promise<Record<string, unknown> | null> {
  const rows = await db
    .delete(schema.verification)
    .where(and(eq(schema.verification.identifier, identifier), gt(schema.verification.expiresAt, now)))
    .returning({ value: schema.verification.value });
  if (rows.length === 0) {
    await db.delete(schema.verification).where(eq(schema.verification.identifier, identifier));
    return null;
  }
  try {
    const parsed = JSON.parse(rows[0]!.value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function createOAuthHandoff(db: Database, input: { userId: string; ownerId: string }, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await put(db, HANDOFF + hashOf(token), input, HANDOFF_TTL_MS, now);
  return token;
}

export async function consumeOAuthHandoff(db: Database, token: string, now = new Date()): Promise<{ userId: string; ownerId: string } | null> {
  if (token.length < 20 || token.length > 200) return null;
  const value = await take(db, HANDOFF + hashOf(token), now);
  return value && typeof value.userId === "string" && typeof value.ownerId === "string" ? { userId: value.userId, ownerId: value.ownerId } : null;
}

export async function bindOAuthState(db: Database, state: string, userId: string, now = new Date()): Promise<void> {
  await put(db, STATE + hashOf(state), { userId }, OAUTH_STATE_TTL_MS, now);
}

/** Whose consent a callback belongs to; the record is used up by the lookup. */
export async function takeOAuthState(db: Database, state: string, now = new Date()): Promise<string | null> {
  const value = await take(db, STATE + hashOf(state), now);
  return value && typeof value.userId === "string" ? value.userId : null;
}
