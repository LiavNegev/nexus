import { and, asc, eq, ne } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { SharePermission } from "@panel/db/schema";
import { listInstances, type InstanceSummary } from "./authz";

/** Shares of module instances (ADR-003). Callers must already have checked who may manage. */

const { moduleInstances, shares, user } = schema;

export interface UserRef {
  id: string;
  name: string;
  email: string;
}

export interface ShareView {
  id: string;
  instanceId: string;
  grantee: UserRef;
  permission: SharePermission;
  createdAt: string;
}

const shareColumns = {
  id: shares.id,
  instanceId: shares.instanceId,
  permission: shares.permission,
  createdAt: shares.createdAt,
  granteeId: user.id,
  granteeName: user.name,
  granteeEmail: user.email,
};

type ShareRow = { id: string; instanceId: string; permission: SharePermission; createdAt: Date; granteeId: string; granteeName: string; granteeEmail: string };

const toView = (r: ShareRow): ShareView => ({
  id: r.id,
  instanceId: r.instanceId,
  permission: r.permission,
  createdAt: r.createdAt.toISOString(),
  grantee: { id: r.granteeId, name: r.granteeName, email: r.granteeEmail },
});

async function getShare(db: Database, instanceId: string, shareId: string): Promise<ShareView | null> {
  if (!UUID.test(shareId)) return null;
  const [row] = await db
    .select(shareColumns)
    .from(shares)
    .innerJoin(user, eq(user.id, shares.granteeId))
    .where(and(eq(shares.id, shareId), eq(shares.instanceId, instanceId)))
    .limit(1);
  return row ? toView(row) : null;
}

export async function listShares(db: Database, instanceId: string): Promise<ShareView[]> {
  const rows = await db.select(shareColumns).from(shares).innerJoin(user, eq(user.id, shares.granteeId)).where(eq(shares.instanceId, instanceId)).orderBy(asc(shares.createdAt));
  return rows.map(toView);
}

export type CreateShareResult = { ok: true; share: ShareView; replaced: boolean } | { ok: false; error: "self" | "unknown_user" };

/** Upserts on (instance, grantee): sharing again replaces the permission. */
export async function createShare(
  db: Database,
  input: { instanceId: string; ownerId: string; granteeId: string; permission: SharePermission },
): Promise<CreateShareResult> {
  if (input.granteeId === input.ownerId) return { ok: false, error: "self" };
  const [grantee] = await db.select({ id: user.id }).from(user).where(eq(user.id, input.granteeId)).limit(1);
  if (!grantee) return { ok: false, error: "unknown_user" };
  const [existing] = await db
    .select({ id: shares.id })
    .from(shares)
    .where(and(eq(shares.instanceId, input.instanceId), eq(shares.granteeId, input.granteeId)))
    .limit(1);
  const [row] = await db
    .insert(shares)
    .values({ instanceId: input.instanceId, granteeId: input.granteeId, permission: input.permission })
    .onConflictDoUpdate({ target: [shares.instanceId, shares.granteeId], set: { permission: input.permission } })
    .returning({ id: shares.id });
  if (!row) throw new Error("share upsert returned no row");
  const share = await getShare(db, input.instanceId, row.id);
  if (!share) throw new Error("share vanished");
  return { ok: true, share, replaced: existing !== undefined };
}

export async function updateShare(db: Database, instanceId: string, shareId: string, permission: SharePermission): Promise<ShareView | null> {
  if (!UUID.test(shareId)) return null;
  const rows = await db
    .update(shares)
    .set({ permission })
    .where(and(eq(shares.id, shareId), eq(shares.instanceId, instanceId)))
    .returning({ id: shares.id });
  return rows[0] ? getShare(db, instanceId, shareId) : null;
}

/**
 * The owner revokes or the grantee leaves. Anyone else, and any unknown id, gets null (404).
 * Takes effect immediately: access is resolved from this table on every request.
 */
export async function deleteShare(
  db: Database,
  callerId: string,
  instanceId: string,
  shareId: string,
): Promise<{ granteeId: string; ownerId: string } | null> {
  if (!UUID.test(instanceId) || !UUID.test(shareId)) return null;
  const [row] = await db
    .select({ granteeId: shares.granteeId, ownerId: moduleInstances.ownerId })
    .from(shares)
    .innerJoin(moduleInstances, eq(moduleInstances.id, shares.instanceId))
    .where(and(eq(shares.id, shareId), eq(shares.instanceId, instanceId)))
    .limit(1);
  if (!row || (row.ownerId !== callerId && row.granteeId !== callerId)) return null;
  await db.delete(shares).where(eq(shares.id, shareId));
  return row;
}

export async function renameInstance(db: Database, ownerId: string, instanceId: string, name: string | null): Promise<InstanceSummary | null> {
  const clean = name === null ? null : name.trim() || null;
  await db.update(moduleInstances).set({ name: clean }).where(eq(moduleInstances.id, instanceId));
  const { own } = await listInstances(db, ownerId);
  return own.find((i) => i.id === instanceId) ?? null;
}

/** Everyone except the caller: id, name, e-mail only (nothing else about other users leaks). */
export async function listDirectory(db: Database, callerId: string): Promise<UserRef[]> {
  return db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(ne(user.id, callerId)).orderBy(asc(user.name));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
