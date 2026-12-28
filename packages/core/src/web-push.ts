import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, eq, or } from "drizzle-orm";
import * as webPush from "web-push";
import { decryptSecret, encryptSecret } from "./crypto";
import { parsePanelOrigins } from "./security";

// Web push (ADR-029): the server's key pair, the browsers that asked for it, and one send.

const { systemState, webPushSubscriptions: subscriptions } = schema;

const VAPID_KEY = "webPush.vapid";
const SEND_TIMEOUT_MS = 10_000;
/** A push that cannot be delivered for this long is dropped: a reminder from this morning helps nobody tonight. */
const TTL_SECONDS = 4 * 60 * 60;

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/**
 * The server's key pair, made on first use. Browsers tie their subscription to the public key, so
 * it must never change: whoever inserts first wins, and everyone reads back what is stored.
 */
export async function vapidKeys(db: Database): Promise<VapidKeys> {
  const read = async (): Promise<VapidKeys | null> => {
    const [row] = await db.select({ value: systemState.value }).from(systemState).where(eq(systemState.key, VAPID_KEY)).limit(1);
    const value = row?.value as { publicKey: string; privateKeyEnc: string } | undefined;
    return value ? { publicKey: value.publicKey, privateKey: decryptSecret(value.privateKeyEnc) } : null;
  };
  const existing = await read();
  if (existing) return existing;
  const { publicKey, privateKey } = webPush.generateVAPIDKeys();
  await db.insert(systemState).values({ key: VAPID_KEY, value: { publicKey, privateKeyEnc: encryptSecret(privateKey) } }).onConflictDoNothing();
  return (await read())!;
}

/** Push services want to know who is sending. Our own https address, never a person's e-mail. */
export const vapidSubject = (env: Record<string, string | undefined> = process.env): string =>
  parsePanelOrigins(env).find((origin) => origin.startsWith("https://")) ?? "https://github.com/LiavNegev/nexus";

// The server posts to the address a browser hands in, so only the push services browsers really use
// are accepted: anything else would let a user aim the server at other machines (SSRF).
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_DOMAINS = [".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com"];

export function isPushEndpoint(value: string): boolean {
  if (value.length > 2000 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.includes(url.hostname) || PUSH_DOMAINS.some((domain) => url.hostname.endsWith(domain));
}

const bytes = (value: string) => (/^[A-Za-z0-9_-]+={0,2}$/.test(value) ? Buffer.from(value, "base64url") : Buffer.alloc(0));

export interface BrowserSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** An uncompressed P-256 point and a 16-byte secret, as every browser sends. */
export const validPushKeys = ({ p256dh, auth }: BrowserSubscription["keys"]) => bytes(p256dh).length === 65 && bytes(p256dh)[0] === 4 && bytes(auth).length === 16;

/**
 * One subscription per session, since a session is one browser. An address already known moves to
 * the caller: the same browser, where someone else was signed in before.
 */
export async function saveSubscription(db: Database, owner: { userId: string; sessionId: string }, { endpoint, keys }: BrowserSubscription): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(subscriptions).where(or(eq(subscriptions.sessionId, owner.sessionId), eq(subscriptions.endpoint, endpoint)));
    const values = { ...owner, endpoint, p256dh: keys.p256dh, auth: keys.auth };
    await tx.insert(subscriptions).values(values).onConflictDoUpdate({ target: subscriptions.endpoint, set: values });
  });
}

export async function removeSubscription(db: Database, userId: string, endpoint: string): Promise<void> {
  await db.delete(subscriptions).where(and(eq(subscriptions.userId, userId), eq(subscriptions.endpoint, endpoint)));
}

export async function hasSubscription(db: Database, sessionId: string): Promise<boolean> {
  const [row] = await db.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.sessionId, sessionId)).limit(1);
  return !!row;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Path inside the panel. */
  link: string;
  /** A later message with the same tag replaces the earlier one on screen. */
  tag: string;
  dir: "rtl" | "ltr";
  lang: string;
}

/** gone: the browser dropped the subscription, forget it. */
export type PushOutcome = "sent" | "gone" | "failed";

export interface SendOptions {
  vapid: VapidKeys;
  subject: string;
  /** Tests only: a local push service that is not on the list. */
  allowEndpoint?: (endpoint: string) => boolean;
}

export async function sendPush(subscription: BrowserSubscription, message: PushMessage, { vapid, subject, allowEndpoint = isPushEndpoint }: SendOptions): Promise<PushOutcome> {
  // Checked again when sending: a row must not outlive a change of the list.
  if (!allowEndpoint(subscription.endpoint)) return "gone";
  const { host } = new URL(subscription.endpoint);
  try {
    const request = webPush.generateRequestDetails(subscription, JSON.stringify(message), { TTL: TTL_SECONDS, urgency: "high", vapidDetails: { subject, ...vapid } });
    const headers = Object.entries(request.headers).filter(([name]) => name !== "Content-Length");
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: Object.fromEntries(headers.map(([name, value]) => [name, String(value)])),
      body: new Uint8Array(request.body as Buffer),
      // A redirect could lead anywhere, past the list of hosts.
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    console.error(`[web-push] ${host} answered ${response.status}`);
  } catch (error) {
    // Never the endpoint itself: whoever knows it can push to that browser.
    console.error(`[web-push] ${host}:`, error instanceof Error ? error.name : "failed");
  }
  return "failed";
}
