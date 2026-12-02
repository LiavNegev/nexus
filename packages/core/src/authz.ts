import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { SHAREABLE_MODULES, type ShareableModule, type SharePermission } from "@panel/db/schema";

/**
 * The one place that decides who may touch which module data (ADR-003, ADR-003a).
 *
 * Every user owns exactly one instance per shareable module. The module's data tables are
 * keyed by the owner's user id, so a successful check returns `ownerId`: pass it to the
 * existing store functions instead of the caller's id.
 *
 * A caller without access gets `null`. Routes answer 404 for null, never 403, so the
 * existence of other people's instances does not leak.
 */

const { moduleInstances, shares, user } = schema;

export { SHAREABLE_MODULES, type ShareableModule };

/** What the caller needs: read, change data, or owner-only actions (credentials, sharing). */
export type Need = "view" | "edit" | "owner";
/** What the caller has on an instance. */
export type Access = "owner" | SharePermission;

const RANK: Record<Access, number> = { view: 1, edit: 2, owner: 3 };

export function satisfies(access: Access, need: Need): boolean {
  return RANK[access] >= RANK[need];
}

export function isShareableModule(value: string): value is ShareableModule {
  return (SHAREABLE_MODULES as readonly string[]).includes(value);
}

export interface InstanceAccess {
  instanceId: string;
  module: ShareableModule;
  /** Pass this to the module's store functions. */
  ownerId: string;
  access: Access;
}

/**
 * Creates the user's instances for every shareable module (idempotent). Called when a user
 * is created; migration 0011 did it for users that existed before v2.
 */
export async function ensureInstances(db: Database, userId: string): Promise<void> {
  await db
    .insert(moduleInstances)
    .values(SHAREABLE_MODULES.map((module) => ({ ownerId: userId, module })))
    .onConflictDoNothing();
}

/** The caller's own instance of a module (created on first use). */
export async function ownInstance(db: Database, userId: string, module: ShareableModule): Promise<InstanceAccess> {
  const find = () =>
    db
      .select({ id: moduleInstances.id })
      .from(moduleInstances)
      .where(and(eq(moduleInstances.ownerId, userId), eq(moduleInstances.module, module)))
      .limit(1);
  let [row] = await find();
  if (!row) {
    await ensureInstances(db, userId);
    [row] = await find();
  }
  if (!row) throw new Error(`instance for ${module} could not be created`);
  return { instanceId: row.id, module, ownerId: userId, access: "owner" };
}

/**
 * Resolves which instance a request acts on and whether the caller may do `need` there.
 *
 * - `instanceId` null/undefined → the caller's own instance (always "owner").
 * - otherwise the instance must be of `module` and either owned by the caller or shared
 *   with them at a permission that satisfies `need`. Shares never grant "owner".
 *
 * Returns null when the instance does not exist, is another module, or access is
 * insufficient. Malformed ids also return null (no exception reaches the client).
 */
export async function resolveAccess(
  db: Database,
  callerId: string,
  module: ShareableModule,
  instanceId: string | null | undefined,
  need: Need,
): Promise<InstanceAccess | null> {
  if (instanceId === null || instanceId === undefined || instanceId === "") {
    return ownInstance(db, callerId, module);
  }
  if (!UUID.test(instanceId)) return null;

  const [row] = await db
    .select({ id: moduleInstances.id, ownerId: moduleInstances.ownerId, module: moduleInstances.module, permission: shares.permission })
    .from(moduleInstances)
    .leftJoin(shares, and(eq(shares.instanceId, moduleInstances.id), eq(shares.granteeId, callerId)))
    .where(eq(moduleInstances.id, instanceId))
    .limit(1);
  if (!row || row.module !== module) return null;

  const access: Access | null = row.ownerId === callerId ? "owner" : (row.permission ?? null);
  if (!access || !satisfies(access, need)) return null;
  return { instanceId: row.id, module, ownerId: row.ownerId, access };
}

/** Same as resolveAccess but by instance id only (module unknown, e.g. a widget block). */
export async function resolveAnyAccess(db: Database, callerId: string, instanceId: string, need: Need): Promise<InstanceAccess | null> {
  if (!UUID.test(instanceId)) return null;
  const [row] = await db.select({ module: moduleInstances.module }).from(moduleInstances).where(eq(moduleInstances.id, instanceId)).limit(1);
  if (!row) return null;
  return resolveAccess(db, callerId, row.module, instanceId, need);
}

export interface InstanceSummary {
  id: string;
  module: ShareableModule;
  name: string | null;
  owner: { id: string; name: string; email: string };
  permission: Access;
}

/** The caller's own instances and the ones shared with them (GET /instances). */
export async function listInstances(db: Database, callerId: string): Promise<{ own: InstanceSummary[]; shared: InstanceSummary[] }> {
  await ensureInstances(db, callerId);
  const base = {
    id: moduleInstances.id,
    module: moduleInstances.module,
    name: moduleInstances.name,
    ownerId: user.id,
    ownerName: user.name,
    ownerEmail: user.email,
  };
  const ownRows = await db.select(base).from(moduleInstances).innerJoin(user, eq(user.id, moduleInstances.ownerId)).where(eq(moduleInstances.ownerId, callerId));
  const sharedRows = await db
    .select({ ...base, permission: shares.permission })
    .from(shares)
    .innerJoin(moduleInstances, eq(moduleInstances.id, shares.instanceId))
    .innerJoin(user, eq(user.id, moduleInstances.ownerId))
    .where(eq(shares.granteeId, callerId));
  const order = (a: { module: string }, b: { module: string }) => SHAREABLE_MODULES.indexOf(a.module as ShareableModule) - SHAREABLE_MODULES.indexOf(b.module as ShareableModule);
  const toSummary = (r: (typeof ownRows)[number], permission: Access): InstanceSummary => ({
    id: r.id,
    module: r.module,
    name: r.name,
    owner: { id: r.ownerId, name: r.ownerName, email: r.ownerEmail },
    permission,
  });
  return {
    own: ownRows.sort(order).map((r) => toSummary(r, "owner")),
    shared: sharedRows.sort(order).map((r) => toSummary(r, r.permission)),
  };
}

/** Ids of users who can see an instance (owner + grantees): e.g. whom to notify. */
export async function instanceAudience(db: Database, instanceId: string): Promise<string[]> {
  const [owner] = await db.select({ ownerId: moduleInstances.ownerId }).from(moduleInstances).where(eq(moduleInstances.id, instanceId));
  if (!owner) return [];
  const grantees = await db.select({ id: shares.granteeId }).from(shares).where(eq(shares.instanceId, instanceId));
  return [owner.ownerId, ...grantees.map((g) => g.id)];
}

/** Instances (of any module) the caller can read, by id: for batch widget checks. */
export async function readableInstanceIds(db: Database, callerId: string, ids: string[]): Promise<Set<string>> {
  const valid = ids.filter((id) => UUID.test(id));
  if (!valid.length) return new Set();
  const rows = await db
    .select({ id: moduleInstances.id, ownerId: moduleInstances.ownerId, grantee: shares.granteeId })
    .from(moduleInstances)
    .leftJoin(shares, and(eq(shares.instanceId, moduleInstances.id), eq(shares.granteeId, callerId)))
    .where(inArray(moduleInstances.id, valid));
  return new Set(rows.filter((r) => r.ownerId === callerId || r.grantee === callerId).map((r) => r.id));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
