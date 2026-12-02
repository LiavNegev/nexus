import { asc, eq, sql } from "drizzle-orm";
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
}

const columns = { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
const toView = (r: { id: string; name: string; email: string; role: Role; createdAt: Date }): UserView => ({ ...r, createdAt: r.createdAt.toISOString() });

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
