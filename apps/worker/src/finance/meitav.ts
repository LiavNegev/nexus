import type { Credentials, SyncResult } from "@panel/core/finance";

/**
 * Meitav Trade runs on the Spark / OrderNet platform. Its login endpoint is
 * known from open-source clients, but those do not cover the one-time SMS code
 * that Meitav asks for, and the data responses use compressed field names.
 *
 * This first version only attempts the login and reports exactly what the
 * server answered, so the next step can be built on facts instead of guesses.
 * It never stores or logs the credentials or the session token.
 */

const BASE = "https://sparkmeitav.ordernet.co.il";

export async function syncMeitav(credentials: Credentials): Promise<SyncResult> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/Auth/Authenticate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: `${BASE}/`, "Accept-Language": "he" },
      body: JSON.stringify({ username: credentials.username, password: credentials.password }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    return { ok: false, errorType: "timeout", message: `Could not reach Meitav Trade: ${error instanceof Error ? error.message : String(error)}` };
  }

  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  // "a" is the login status; "l" is the session token. Only the status and the
  // names of the fields are reported, never their values.
  const status = typeof body?.a === "string" ? body.a : `HTTP ${response.status}`;
  const fieldNames = body ? Object.keys(body).join(",") : "none";
  const hasToken = typeof body?.l === "string" && body.l.length > 0;

  if (status === "Success" || status === "PasswordExpiredGrace") {
    return {
      ok: false,
      errorType: "provider_error",
      message: `Login accepted (status ${status}, token ${hasToken ? "received" : "missing"}). Fetching holdings is not built yet.`,
    };
  }
  if (/password|credential|user/i.test(status) && !/otp|sms|code|factor/i.test(status)) {
    return { ok: false, errorType: "invalid_credentials", message: `Meitav Trade refused the login (status ${status}).` };
  }
  return {
    ok: false,
    errorType: "otp_required",
    message: `Meitav Trade asked for another step (status ${status}; response fields: ${fieldNames}). The SMS-code step is not built yet.`,
  };
}
