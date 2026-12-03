/**
 * The server-level Google OAuth client (ADR-005): one client for the whole panel, from the
 * environment, so a user does not have to create their own in Google Cloud Console.
 * A user who stored their own client keeps using it.
 */

export const OAUTH_CALLBACK_PATH = "/api/v1/calendar/oauth/callback";

/** What the panel's addresses are, read from the environment (injectable for tests). */
export type PanelEnv = Record<string, string | undefined>;

/**
 * The first https:// address among PANEL_URL (docker-compose hands it to the web container
 * as BETTER_AUTH_URL) and PANEL_TRUSTED_ORIGINS, as a bare origin. Google refuses plain-http
 * redirect addresses, so this is where OAuth has to come back to. null when there is none.
 */
export function httpsOrigin(env: PanelEnv = process.env): string | null {
  const candidates = [env.BETTER_AUTH_URL || env.PANEL_URL || "", ...(env.PANEL_TRUSTED_ORIGINS ?? "").split(",")];
  for (const value of candidates) {
    try {
      const url = new URL(value.trim());
      if (url.protocol === "https:") return url.origin;
    } catch {
      // Empty or malformed entry: skip it.
    }
  }
  return null;
}

/** The server client's id and secret, or null when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not both set. */
export function serverClientCredentials(env: PanelEnv = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** The redirect URI to register in Google Cloud Console for the server client, or null without an https address. */
export function serverRedirectUri(env: PanelEnv = process.env): string | null {
  const origin = httpsOrigin(env);
  return origin ? origin + OAUTH_CALLBACK_PATH : null;
}

export interface ServerClientInfo {
  /** GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. */
  configured: boolean;
  /** Where Google will send the browser back; null when the panel has no https address. */
  redirectUri: string | null;
}

export function serverClientInfo(env: PanelEnv = process.env): ServerClientInfo {
  return { configured: serverClientCredentials(env) !== null, redirectUri: serverRedirectUri(env) };
}
