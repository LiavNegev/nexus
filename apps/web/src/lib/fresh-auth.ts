import "server-only";
import { headers } from "next/headers";
import { getAuth } from "./auth";

/**
 * Asks for the account password again before a sensitive action (installing or
 * removing apps). Every such endpoint goes through here, so stronger checks later
 * (2FA, a short "unlocked" window) are a change in this one file.
 * After 5 wrong passwords in 10 minutes the user is locked out for the rest of that window.
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map<string, number[]>();

export type FreshAuthResult = "ok" | "invalid" | "locked";

export async function requireFreshAuth(userId: string, password: unknown): Promise<FreshAuthResult> {
  const now = Date.now();
  const recent = (failures.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  failures.set(userId, recent);
  if (recent.length >= MAX_FAILURES) return "locked";
  // Counted before checking, so many requests sent at once cannot all slip under the limit;
  // a correct password takes its own attempt back.
  recent.push(now);
  if (typeof password !== "string" || password.length === 0 || password.length > 256) return "invalid";
  try {
    await getAuth().api.verifyPassword({ body: { password }, headers: await headers() });
    recent.splice(recent.indexOf(now), 1);
    return "ok";
  } catch {
    return "invalid";
  }
}
