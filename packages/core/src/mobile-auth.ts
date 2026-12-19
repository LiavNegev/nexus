import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/**
 * Mobile sign-in (ADR-008): authorization-code flow with PKCE (RFC 7636, method S256).
 * One-time codes live in better-auth's existing `verification` table, so no new table:
 *   identifier = "mobile-code:" + sha256(code)   (the code itself is never stored)
 *   value      = JSON { userId, codeChallenge }
 *   expiresAt  = now + 60 s
 */

export const MOBILE_CLIENT_ID = "nexus-android";
export const MOBILE_REDIRECT_URI = "nexus://auth";
export const MOBILE_CODE_TTL_MS = 60_000;
const PREFIX = "mobile-code:";
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export interface AuthorizeParams {
  response_type: "code";
  client_id: typeof MOBILE_CLIENT_ID;
  redirect_uri: typeof MOBILE_REDIRECT_URI;
  code_challenge_method: "S256";
  code_challenge: string;
  state: string;
}

/**
 * Validates the query of /oauth/mobile/authorize. Anything unexpected returns null and the
 * page shows an error instead of redirecting (a redirect with attacker-chosen values would
 * be an open redirect). Repeated parameters (arrays) are rejected.
 */
export function parseAuthorizeParams(input: Record<string, string | string[] | undefined | null>): AuthorizeParams | null {
  const get = (name: string) => (typeof input[name] === "string" ? (input[name] as string) : null);
  const challenge = get("code_challenge");
  const state = get("state");
  if (get("response_type") !== "code" || get("client_id") !== MOBILE_CLIENT_ID || get("redirect_uri") !== MOBILE_REDIRECT_URI) return null;
  if (get("code_challenge_method") !== "S256") return null;
  if (!challenge || challenge.length < 43 || challenge.length > 128 || !BASE64URL.test(challenge)) return null;
  if (!state || state.length > 200) return null;
  return { response_type: "code", client_id: MOBILE_CLIENT_ID, redirect_uri: MOBILE_REDIRECT_URI, code_challenge_method: "S256", code_challenge: challenge, state };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** BASE64URL(SHA256(verifier)), the S256 transform of RFC 7636 section 4.2. */
export function pkceChallenge(verifier: string): string {
  return sha256(verifier).toString("base64url");
}

/** Timing-safe comparison of the stored challenge with the one derived from the verifier. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  const expected = Buffer.from(pkceChallenge(verifier));
  const actual = Buffer.from(challenge);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const identifierFor = (code: string) => `${PREFIX}${sha256(code).toString("hex")}`;

/** Creates a one-time code for `userId`, bound to the app's PKCE challenge. */
export async function createMobileCode(db: Database, input: { userId: string; codeChallenge: string }, now = new Date()): Promise<string> {
  const code = randomBytes(32).toString("base64url");
  await db.insert(schema.verification).values({
    id: randomUUID(),
    identifier: identifierFor(code),
    value: JSON.stringify({ userId: input.userId, codeChallenge: input.codeChallenge }),
    expiresAt: new Date(now.getTime() + MOBILE_CODE_TTL_MS),
  });
  return code;
}

/**
 * Consumes a code atomically: a single DELETE ... RETURNING, so two concurrent exchanges
 * cannot both succeed. Expired codes are not returned (and are removed by the cleanup below).
 */
export async function consumeMobileCode(db: Database, code: string, now = new Date()): Promise<{ userId: string; codeChallenge: string } | null> {
  const identifier = identifierFor(code);
  const rows = await db
    .delete(schema.verification)
    .where(and(eq(schema.verification.identifier, identifier), gt(schema.verification.expiresAt, now)))
    .returning({ value: schema.verification.value });
  if (rows.length === 0) {
    // Also drop an expired copy, so used-up rows do not pile up.
    await db.delete(schema.verification).where(eq(schema.verification.identifier, identifier));
    return null;
  }
  try {
    const parsed = JSON.parse(rows[0]!.value) as { userId?: unknown; codeChallenge?: unknown };
    return typeof parsed.userId === "string" && typeof parsed.codeChallenge === "string" ? { userId: parsed.userId, codeChallenge: parsed.codeChallenge } : null;
  } catch {
    return null;
  }
}

/** The app-link the browser is sent to after the user's decision. */
export function mobileRedirect(params: { code?: string; error?: "access_denied"; state: string }): string {
  const query = new URLSearchParams();
  if (params.code) query.set("code", params.code);
  if (params.error) query.set("error", params.error);
  query.set("state", params.state);
  return `${MOBILE_REDIRECT_URI}?${query.toString()}`;
}

export const MOBILE_APP_PACKAGE = "io.github.liavnegev.nexus";

export interface ReturnParams {
  code?: string;
  error?: "access_denied";
  state: string;
}

/** Same-origin page that shows the "Return to the app" button (Chrome will not open an app from a redirect after a form POST). */
export function mobileReturnPath(params: ReturnParams): string {
  return `/oauth/mobile/return?${mobileRedirect(params).split("?")[1]}`;
}

/** Validates the query of the return page: nothing unexpected is ever put into a link. */
export function parseReturnParams(input: Record<string, string | string[] | undefined | null>): ReturnParams | null {
  const get = (name: string) => (typeof input[name] === "string" ? (input[name] as string) : null);
  const state = get("state");
  const code = get("code");
  const error = get("error");
  if (!state || state.length > 200) return null;
  if (error !== null) return error === "access_denied" && code === null ? { error, state } : null;
  if (!code || code.length < 20 || code.length > 128 || !BASE64URL.test(code)) return null;
  return { code, state };
}

/** Chrome's documented way to open an installed app from a link tap; the plain nexus:// link stays as the fallback. */
export function mobileIntentUrl(params: ReturnParams): string {
  return `intent://${mobileRedirect(params).slice("nexus://".length)}#Intent;scheme=nexus;package=${MOBILE_APP_PACKAGE};end`;
}

// ---------------------------------------------------------------------------------------------
// In-app sign-in with a second step (ADR-025). The password step answers a challenge; the app
// sends it back with a code. Only the sha256 of the challenge is stored.

export const LOGIN_CHALLENGE_TTL_MS = 5 * 60_000;
export const LOGIN_CHALLENGE_MAX_ATTEMPTS = 5;

const challengeHash = (challenge: string) => sha256(challenge).toString("hex");

/** Starts a pending two-step sign-in for `userId`; returns the secret challenge for the app. */
export async function createLoginChallenge(db: Database, userId: string, now = new Date()): Promise<string> {
  const challenge = randomBytes(32).toString("base64url");
  // Sweep expired rows here, so no extra job is needed.
  await db.delete(schema.mobileLoginChallenges).where(lt(schema.mobileLoginChallenges.expiresAt, now));
  await db.insert(schema.mobileLoginChallenges).values({ challengeHash: challengeHash(challenge), userId, expiresAt: new Date(now.getTime() + LOGIN_CHALLENGE_TTL_MS) });
  return challenge;
}

export interface LoginAttempt {
  id: string;
  userId: string;
  /** Attempts used including this one. */
  attempt: number;
}

/**
 * Spends one attempt before the code is even checked, in one UPDATE, so parallel guesses cannot
 * exceed the budget. Returns null for an unknown, expired or used-up challenge.
 */
export async function takeLoginAttempt(db: Database, challenge: string, now = new Date()): Promise<LoginAttempt | null> {
  const t = schema.mobileLoginChallenges;
  const rows = await db
    .update(t)
    .set({ attempts: sql`${t.attempts} + 1` })
    .where(and(eq(t.challengeHash, challengeHash(challenge)), gt(t.expiresAt, now), lt(t.attempts, LOGIN_CHALLENGE_MAX_ATTEMPTS)))
    .returning({ id: t.id, userId: t.userId, attempts: t.attempts });
  const row = rows[0];
  return row ? { id: row.id, userId: row.userId, attempt: row.attempts } : null;
}

/** After a wrong code: the last allowed attempt burns the challenge. */
export async function failLoginAttempt(db: Database, attempt: LoginAttempt): Promise<void> {
  if (attempt.attempt >= LOGIN_CHALLENGE_MAX_ATTEMPTS) await db.delete(schema.mobileLoginChallenges).where(eq(schema.mobileLoginChallenges.id, attempt.id));
}

/** After a right code: deletes the challenge; false if a parallel request already used it. */
export async function consumeLoginChallenge(db: Database, attempt: LoginAttempt): Promise<boolean> {
  const rows = await db.delete(schema.mobileLoginChallenges).where(eq(schema.mobileLoginChallenges.id, attempt.id)).returning({ id: schema.mobileLoginChallenges.id });
  return rows.length === 1;
}

// --- TOTP (RFC 6238) --------------------------------------------------------------------------
// better-auth lives in apps/web only, so the check is repeated here from the RFC: SHA-1, 30 s,
// 6 digits, the same previous/current/next window better-auth accepts.

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(text: string): Buffer {
  let bits = "";
  for (const char of text.replace(/=+$/, "").toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) return Buffer.alloc(0);
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/**
 * `secret` is the decrypted value better-auth stored: normally the raw secret text (used as key
 * bytes as-is), or "base32:<secret>" for secrets imported from another provider.
 */
export function verifyTotp(secret: string, code: string, now = Date.now()): boolean {
  const normalized = code.replace(/\s+/g, "");
  if (!/^[0-9]{6}$/.test(normalized)) return false;
  const key = secret.startsWith("base32:") ? base32Decode(secret.slice(7)) : Buffer.from(secret, "utf8");
  const step = Math.floor(now / 30_000);
  let ok = false;
  for (const offset of [-1, 0, 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step + offset));
    const hmac = createHmac("sha1", key).update(counter).digest();
    const start = hmac[hmac.length - 1]! & 0x0f;
    const expected = String((hmac.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
    // No early exit: every window is compared, in constant time.
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) ok = true;
  }
  return ok;
}

// --- Account lockout, shared with the web sign-in ---------------------------------------------
// better-auth locks the two-factor row after 10 consecutive failures for 15 minutes; the app
// path honours and feeds the same counter so the app is not a way around it.

export const TWO_FACTOR_MAX_FAILURES = 10;
export const TWO_FACTOR_LOCK_MS = 15 * 60_000;

export async function isTwoFactorLocked(db: Database, userId: string, now = new Date()): Promise<boolean> {
  const [row] = await db.select({ lockedUntil: schema.twoFactor.lockedUntil }).from(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
  return !!row?.lockedUntil && row.lockedUntil.getTime() > now.getTime();
}

export async function recordTwoFactorFailure(db: Database, userId: string, now = new Date()): Promise<void> {
  const t = schema.twoFactor;
  const [row] = await db.update(t).set({ failedVerificationCount: sql`${t.failedVerificationCount} + 1` }).where(eq(t.userId, userId)).returning({ count: t.failedVerificationCount });
  if (row && row.count >= TWO_FACTOR_MAX_FAILURES) {
    await db.update(t).set({ lockedUntil: new Date(now.getTime() + TWO_FACTOR_LOCK_MS) }).where(eq(t.userId, userId));
  }
}

export async function resetTwoFactorFailures(db: Database, userId: string): Promise<void> {
  await db.update(schema.twoFactor).set({ failedVerificationCount: 0, lockedUntil: null }).where(eq(schema.twoFactor.userId, userId));
}
