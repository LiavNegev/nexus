import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";

/**
 * Firebase Cloud Messaging (HTTP v1) for "a new app version is out" (ADR-025). The OAuth token
 * is minted from the service-account JSON with node:crypto, so no Google library is needed.
 */
export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface PushEndpoints {
  fcmBase?: string;
  fetch?: typeof fetch;
}

export async function loadServiceAccount(file: string): Promise<ServiceAccount> {
  const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<ServiceAccount>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error("service account file lacks project_id, client_email or private_key");
  return { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key, token_uri: parsed.token_uri };
}

const b64 = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** The signed JWT assertion Google exchanges for an access token (RFC 7523). */
export function signAssertion(account: ServiceAccount, now = Math.floor(Date.now() / 1000)): string {
  const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64(JSON.stringify({ iss: account.client_email, scope: FCM_SCOPE, aud: account.token_uri ?? "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(account.private_key);
  return `${header}.${claims}.${b64(signature)}`;
}

export async function fetchAccessToken(account: ServiceAccount, io: PushEndpoints = {}): Promise<string> {
  const doFetch = io.fetch ?? fetch;
  const response = await doFetch(account.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signAssertion(account) }),
  });
  if (!response.ok) throw new Error(`Google token request failed: ${response.status}`);
  const body = (await response.json()) as { access_token?: string };
  if (!body.access_token) throw new Error("Google token answer had no access_token");
  return body.access_token;
}

export interface AppUpdatePush {
  versionCode: number;
  versionName: string;
}

export type SendResult = "sent" | "unregistered" | "failed";

/** One data message to one device. UNREGISTERED / NOT_FOUND mean the token is dead and should be removed. */
export async function sendAppUpdate(accessToken: string, projectId: string, token: string, update: AppUpdatePush, io: PushEndpoints = {}): Promise<SendResult> {
  const doFetch = io.fetch ?? fetch;
  const base = io.fcmBase ?? "https://fcm.googleapis.com";
  const response = await doFetch(`${base}/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    // Data-only and high priority, so the app's service wakes and decides what to show.
    body: JSON.stringify({ message: { token, data: { type: "app_update", versionCode: String(update.versionCode), versionName: update.versionName }, android: { priority: "HIGH" } } }),
  });
  if (response.ok) return "sent";
  const body = (await response.json().catch(() => null)) as { error?: { status?: string; details?: { errorCode?: string }[] } } | null;
  const status = body?.error?.status;
  const codes = (body?.error?.details ?? []).map((d) => d.errorCode);
  if (response.status === 404 || status === "NOT_FOUND" || codes.includes("UNREGISTERED")) return "unregistered";
  return "failed";
}

/** Sends to every token; returns the tokens FCM says are gone and how many were delivered. */
export async function broadcastAppUpdate(account: ServiceAccount, tokens: string[], update: AppUpdatePush, io: PushEndpoints = {}): Promise<{ sent: number; failed: number; dead: string[] }> {
  if (tokens.length === 0) return { sent: 0, failed: 0, dead: [] };
  const accessToken = await fetchAccessToken(account, io);
  const result = { sent: 0, failed: 0, dead: [] as string[] };
  for (const token of tokens) {
    const outcome = await sendAppUpdate(accessToken, account.project_id, token, update, io);
    if (outcome === "sent") result.sent++;
    else if (outcome === "unregistered") result.dead.push(token);
    else result.failed++;
  }
  return result;
}
