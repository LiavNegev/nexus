import { decryptSecret, encryptSecret } from "./crypto";

/**
 * Third-party tokens in better-auth's `account` table (Google sign-in, arriving later).
 *
 * better-auth's own `account.encryptOAuthTokens` encrypts access and refresh tokens (with a key
 * derived from BETTER_AUTH_SECRET) but leaves `idToken` in clear text. The id token is a signed
 * statement about the user (e-mail, subject) and is not needed after sign-in, but it still
 * should not sit readable in a database backup, so we encrypt it ourselves with the panel's
 * normal secret key (APP_ENCRYPTION_KEY, same as bank and calendar credentials).
 *
 * Reading: `revealIdToken(row.idToken)`. Access/refresh tokens are decrypted by better-auth
 * itself (getAccessToken / refreshToken endpoints) when its option is on.
 */

const PREFIX = "v1:";

/** Encrypts an id token for storage; null/empty and already-encrypted values pass through. */
export function protectIdToken(value: string | null | undefined): string | null | undefined {
  if (!value || value.startsWith(PREFIX)) return value;
  return encryptSecret(value);
}

/** Inverse of `protectIdToken`. Values stored before encryption existed are returned unchanged. */
export function revealIdToken(value: string | null | undefined): string | null | undefined {
  if (!value || !value.startsWith(PREFIX)) return value;
  return decryptSecret(value);
}
