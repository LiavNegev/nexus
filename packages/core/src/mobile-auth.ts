import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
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
