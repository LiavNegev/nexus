import { and, asc, eq, like, sql } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";

/** User administration (admin routes only). */

const { user } = schema;
type Role = "admin" | "member";

export interface UserView {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
  /** Two-step sign-in is on (ADR-018). */
  twoFactorEnabled: boolean;
}

const columns = { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt, twoFactorEnabled: user.twoFactorEnabled };
const toView = (r: { id: string; name: string; email: string; role: Role; createdAt: Date; twoFactorEnabled: boolean }): UserView => ({ ...r, createdAt: r.createdAt.toISOString() });

export async function listUsers(db: Database): Promise<UserView[]> {
  return (await db.select(columns).from(user).orderBy(asc(user.createdAt))).map(toView);
}

export async function getUser(db: Database, userId: string): Promise<UserView | null> {
  const [row] = await db.select(columns).from(user).where(eq(user.id, userId)).limit(1);
  return row ? toView(row) : null;
}

export type RoleResult = { ok: true; user: UserView; previous: Role } | { ok: false; error: "not_found" | "last_admin" };

/** Demotion is one conditional UPDATE, so two admins demoting each other cannot both succeed. */
export async function setRole(db: Database, userId: string, role: Role): Promise<RoleResult> {
  const current = await getUser(db, userId);
  if (!current) return { ok: false, error: "not_found" };
  if (current.role === role) return { ok: true, user: current, previous: current.role };
  const guard = role === "member" ? sql`and (select count(*) from "user" where role = 'admin') > 1` : sql``;
  const result = await db.execute(sql`update "user" set role = ${role}, updated_at = now() where id = ${userId} ${guard}`);
  if (!result.rowCount) return { ok: false, error: "last_admin" };
  const updated = await getUser(db, userId);
  if (!updated) return { ok: false, error: "not_found" };
  return { ok: true, user: updated, previous: current.role };
}

export type DeleteResult = { ok: true; deleted: UserView } | { ok: false; error: "not_found" | "self" | "last_admin" };

/** Deleting a user cascades to their sessions, instances, shares and data (FKs). */
export async function deleteUser(db: Database, actorId: string, userId: string): Promise<DeleteResult> {
  if (actorId === userId) return { ok: false, error: "self" };
  const current = await getUser(db, userId);
  if (!current) return { ok: false, error: "not_found" };
  const guard = current.role === "admin" ? sql`and (select count(*) from "user" where role = 'admin') > 1` : sql``;
  const result = await db.execute(sql`delete from "user" where id = ${userId} ${guard}`);
  if (!result.rowCount) return { ok: false, error: "last_admin" };
  return { ok: true, deleted: current };
}

export type ResetTwoFactorResult = { ok: true; wasEnabled: boolean } | { ok: false; error: "not_found" };

/**
 * Turns two-step sign-in off for someone who lost both their authenticator and their backup codes
 * (admin action, ADR-018). Removes the secret, every "trust this device" record and all of the
 * user's sessions, so the next sign-in is with the password only and they can set it up again.
 */
export async function resetTwoFactor(db: Database, userId: string): Promise<ResetTwoFactorResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId)).for("update");
    if (!row) return { ok: false, error: "not_found" } as const;
    await tx.update(user).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(user.id, userId));
    await tx.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
    await tx.delete(schema.verification).where(and(eq(schema.verification.value, userId), like(schema.verification.identifier, "trust-device-%")));
    await tx.delete(schema.session).where(eq(schema.session.userId, userId));
    return { ok: true, wasEnabled: row.enabled } as const;
  });
}
