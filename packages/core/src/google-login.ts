import { createHmac, timingSafeEqual } from "node:crypto";
import { httpsOrigin, serverClientCredentials, type PanelEnv } from "./google-oauth";

/**
 * "Sign in with Google" (ADR-004, ADR-008): when it is on, who may use it, and the short-lived
 * marker that carries an invite through the Google round trip.
 */

/** Where better-auth's Google callback lives, under the https origin Google can return to. */
export const GOOGLE_CALLBACK_PATH = "/api/auth/callback/google";

export type GoogleLoginStatus =
  | { enabled: true; clientId: string; clientSecret: string; origin: string; redirectUri: string }
  | { enabled: false; reason: "flag_off" | "no_client" | "no_https_origin" };

/**
 * Google login is on only when the flag is `true`, the server client is configured and the
 * panel has an https address (Google refuses plain http redirects). Anything less: no button
 * and no provider registered at all, so its endpoints answer "provider not found".
 */
export function googleLoginStatus(env: PanelEnv = process.env): GoogleLoginStatus {
  if (env.FEATURE_GOOGLE_LOGIN?.trim().toLowerCase() !== "true") return { enabled: false, reason: "flag_off" };
  const client = serverClientCredentials(env);
  if (!client) return { enabled: false, reason: "no_client" };
  const origin = httpsOrigin(env);
  if (!origin) return { enabled: false, reason: "no_https_origin" };
  return { enabled: true, ...client, origin, redirectUri: origin + GOOGLE_CALLBACK_PATH };
}

/** Cookie that carries the invite marker; only sent to the callback path. */
export const INVITE_COOKIE = "nexus_google_invite";
export const INVITE_COOKIE_PATH = "/api/auth/callback";
export const INVITE_MARKER_TTL_SECONDS = 10 * 60;

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(`nexus-google-invite:${payload}`).digest("base64url");

/**
 * The marker is `base64url(token).expiryUnixSeconds.hmac`. It lives in an httpOnly cookie, so the
 * invite token never appears in a URL (and so never in logs). The HMAC (key: BETTER_AUTH_SECRET)
 * stops tampering with the expiry; the invite itself is still checked against the database.
 */
export function createInviteMarker(token: string, secret: string, now: Date = new Date(), ttlSeconds = INVITE_MARKER_TTL_SECONDS): string {
  const payload = `${Buffer.from(token, "utf8").toString("base64url")}.${Math.floor(now.getTime() / 1000) + ttlSeconds}`;
  return `${payload}.${sign(payload, secret)}`;
}

/** The invite token inside a valid, unexpired marker, or null. */
export function verifyInviteMarker(marker: string | null | undefined, secret: string, now: Date = new Date()): string | null {
  if (!marker || marker.length > 600) return null;
  const parts = marker.split(".");
  if (parts.length !== 3) return null;
  const [encoded, expiry, mac] = parts as [string, string, string];
  const expected = Buffer.from(sign(`${encoded}.${expiry}`, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (!/^\d+$/.test(expiry) || Number(expiry) < Math.floor(now.getTime() / 1000)) return null;
  const token = Buffer.from(encoded, "base64url").toString("utf8");
  return token.length >= 20 && token.length <= 200 ? token : null;
}

/** Reads one cookie out of a Cookie header. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}
