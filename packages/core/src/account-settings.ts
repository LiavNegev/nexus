import { and, eq } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/** Profile fields a person edits on their own account (settings page, ADR-021). */

/** Same rule as the contract's `Username`: 3-32 characters, starts and ends with a letter or digit. */
export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$/;

/** Usernames are typed in any case but stored and compared in lower case. Returns null when invalid. */
export function normalizeUsername(input: string): string | null {
  const value = input.trim().toLowerCase();
  return USERNAME_PATTERN.test(value) ? value : null;
}

export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === "23505";
}

export interface ProfilePatch {
  name?: string;
  /** null removes the username. Already normalised by the caller. */
  username?: string | null;
  locale?: "he" | "en";
  theme?: "system" | "light" | "dark";
  timeFormat?: "24h" | "12h";
  dateFormat?: "dmy" | "mdy" | "ymd";
  weekStart?: "sunday" | "monday";
}

export type ProfileResult = { ok: true } | { ok: false; error: "username_taken" };

/**
 * Updates ONLY the row of `userId`. A taken username is detected by the unique index
 * itself (not check-then-write), so two people claiming the same name cannot both win.
 */
export async function updateProfile(db: Database, userId: string, patch: ProfilePatch): Promise<ProfileResult> {
  try {
    await db.update(schema.user).set({ ...patch, updatedAt: new Date() }).where(eq(schema.user.id, userId));
    return { ok: true };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: "username_taken" };
    throw error;
  }
}

/** True when another account already uses this e-mail (compared case-insensitively). */
export async function emailInUse(db: Database, email: string, exceptUserId: string): Promise<boolean> {
  const rows = await db.select({ id: schema.user.id, email: schema.user.email }).from(schema.user).where(and(eq(schema.user.email, email.trim().toLowerCase())));
  return rows.some((row) => row.id !== exceptUserId);
}
