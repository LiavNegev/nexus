import { eq, sql } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/**
 * Who may create an account (ADR-021). One row in `system_state`, read on every sign-up
 * attempt (never cached), so a change by an admin applies to the very next request.
 * Missing or unreadable means invite_only: what the panel did before this setting existed.
 */

export const REGISTRATION_MODES = ["open", "invite_only", "closed"] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];
export const REGISTRATION_KEY = "registration.mode";
export const DEFAULT_REGISTRATION_MODE: RegistrationMode = "invite_only";

export const isRegistrationMode = (value: unknown): value is RegistrationMode => (REGISTRATION_MODES as readonly unknown[]).includes(value);

export async function getRegistrationMode(db: Database): Promise<RegistrationMode> {
  const [row] = await db.select({ value: schema.systemState.value }).from(schema.systemState).where(eq(schema.systemState.key, REGISTRATION_KEY)).limit(1);
  const mode = row?.value?.mode;
  return isRegistrationMode(mode) ? mode : DEFAULT_REGISTRATION_MODE;
}

/** Returns the previous mode so the caller can audit "from → to". */
export async function setRegistrationMode(db: Database, mode: RegistrationMode): Promise<RegistrationMode> {
  const previous = await getRegistrationMode(db);
  await db
    .insert(schema.systemState)
    .values({ key: REGISTRATION_KEY, value: { mode } })
    .onConflictDoUpdate({ target: schema.systemState.key, set: { value: { mode }, updatedAt: sql`now()` } });
  return previous;
}
