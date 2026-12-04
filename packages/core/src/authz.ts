import { and, eq } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { INSTANCE_MODULES, SHAREABLE_MODULES, type InstanceModule, type ShareableModule, type SharePermission } from "@panel/db/schema";

/**
 * The one place that decides who may touch which module data (ADR-003, ADR-003a, ADR-022).
 *
 * Every user owns exactly one instance per module (INSTANCE_MODULES). The module's data tables
 * are keyed by the owner's user id, so a successful check returns `ownerId`: pass it to the
 * existing store functions instead of the caller's id. Only SHAREABLE_MODULES can be shared;
 * finances, nutrition and the printer are owner-only, whatever rows exist in `shares`.
 *
 * A share names an item (`item_key`): null = the whole instance, otherwise one calendar or one
 * task list. A caller can hold several shares of one instance; for each item the stronger of
 * "whole instance" and "this item" wins. Nothing is cached: every request reads `shares`, so a
 * revoke or downgrade applies to the very next request.
 *
 * A caller without access gets `null`. Routes answer 404 for null, never 403, so the
 * existence of other people's instances does not leak.
 */

const { moduleInstances, shares, user } = schema;

export { INSTANCE_MODULES, SHAREABLE_MODULES, type InstanceModule, type ShareableModule };

/** What the caller needs: read, change data, or owner-only actions (credentials, sharing). */
export type Need = "view" | "edit" | "owner";
/** What the caller has on an instance. */
export type Access = "owner" | SharePermission;

const RANK: Record<Access, number> = { view: 1, edit: 2, owner: 3 };

export function satisfies(access: Access, need: Need): boolean {
  return RANK[access] >= RANK[need];
}

const stronger = (a: Access | null, b: Access | null): Access | null => (a === null ? b : b === null ? a : RANK[a] >= RANK[b] ? a : b);

export function isShareableModule(value: string): value is ShareableModule {
  return (SHAREABLE_MODULES as readonly string[]).includes(value);
}

export interface InstanceAccess {
  instanceId: string;
  module: InstanceModule;
  /** Pass this to the module's store functions. */
  ownerId: string;
  /** The strongest permission the caller has anywhere in this instance. Per item: itemAccess(). */
  access: Access;
  /** What the caller has on every item (a whole-instance share, or "owner"); null = only the items below. */
  base: Access | null;
  /** Permissions from item-level shares (calendar id / task list id → permission). */
  items: Readonly<Record<string, SharePermission>>;
}

/** What the caller has on one item (a calendar id or task list id); null = no access to it. */
export function itemAccess(access: Pick<InstanceAccess, "base" | "items">, itemKey: string): Access | null {
  return stronger(access.base, access.items[itemKey] ?? null);
}

/** Whether the caller may do `need` on this item. Routes answer 404 when false. */
export function canItem(access: Pick<InstanceAccess, "base" | "items">, itemKey: string, need: Need): boolean {
  const have = itemAccess(access, itemKey);
  return have !== null && satisfies(have, need);
}

/** Whether the caller may do `need` on everything in the instance (e.g. create a new task list). */
export function canWholeInstance(access: Pick<InstanceAccess, "base">, need: Need): boolean {
  return access.base !== null && satisfies(access.base, need);
}

/** The items the caller may at least view: null = all of them, else the set of item keys. */
export function visibleItems(access: Pick<InstanceAccess, "base" | "items">): ReadonlySet<string> | null {
  return access.base !== null ? null : new Set(Object.keys(access.items));
}

/**
 * Creates the user's instance for every module (idempotent). Called when a user is created;
 * migration 0011 did it for users that existed before v2.
 */
export async function ensureInstances(db: Database, userId: string): Promise<void> {
  await db
    .insert(moduleInstances)
    .values(INSTANCE_MODULES.map((module) => ({ ownerId: userId, module })))
    .onConflictDoNothing();
}

/** The caller's own instance of a module (created on first use). */
export async function ownInstance(db: Database, userId: string, module: InstanceModule): Promise<InstanceAccess> {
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
  return { instanceId: row.id, module, ownerId: userId, access: "owner", base: "owner", items: {} };
}

/**
 * Resolves which instance a request acts on and whether the caller may do `need` there.
 *
 * - `instanceId` null/undefined → the caller's own instance (always "owner").
 * - otherwise the instance must be of `module` and either owned by the caller or, for a
 *   shareable module, shared with them (whole or by item) at a permission that satisfies
 *   `need`. Shares never grant "owner".
 *
 * Returns null when the instance does not exist, is another module, is not shareable, or access
 * is insufficient. Malformed ids also return null (no exception reaches the client).
 */
export async function resolveAccess(
  db: Database,
  callerId: string,
  module: InstanceModule,
  instanceId: string | null | undefined,
  need: Need,
): Promise<InstanceAccess | null> {
  if (instanceId === null || instanceId === undefined || instanceId === "") {
    return ownInstance(db, callerId, module);
  }
  if (!UUID.test(instanceId)) return null;

  const [row] = await db.select({ id: moduleInstances.id, ownerId: moduleInstances.ownerId, module: moduleInstances.module }).from(moduleInstances).where(eq(moduleInstances.id, instanceId)).limit(1);
  if (!row || row.module !== module) return null;
  if (row.ownerId === callerId) return { instanceId: row.id, module, ownerId: row.ownerId, access: "owner", base: "owner", items: {} };
  // Not shareable: private to the owner even if a share row exists (migration 0014 removed them).
  if (!isShareableModule(module)) return null;

  const rows = await db.select({ itemKey: shares.itemKey, permission: shares.permission }).from(shares).where(and(eq(shares.instanceId, instanceId), eq(shares.granteeId, callerId)));
  if (!rows.length) return null;
  let base: Access | null = null;
  let access: Access | null = null;
  const items: Record<string, SharePermission> = {};
  for (const r of rows) {
    access = stronger(access, r.permission);
    if (r.itemKey === null) base = stronger(base, r.permission);
    else items[r.itemKey] = r.permission;
  }
  if (!access || !satisfies(access, need)) return null;
  return { instanceId: row.id, module, ownerId: row.ownerId, access, base, items };
}

/** Same as resolveAccess but by instance id only (module unknown, e.g. a share route). */
export async function resolveAnyAccess(db: Database, callerId: string, instanceId: string, need: Need): Promise<InstanceAccess | null> {
  if (!UUID.test(instanceId)) return null;
  const [row] = await db.select({ module: moduleInstances.module }).from(moduleInstances).where(eq(moduleInstances.id, instanceId)).limit(1);
  if (!row) return null;
  return resolveAccess(db, callerId, row.module, instanceId, need);
}

export interface InstanceSummary {
  id: string;
  module: InstanceModule;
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
  // An instance shared item by item has several share rows; it is still one instance (strongest permission).
  const sharedBest = new Map<string, (typeof sharedRows)[number]>();
  for (const r of sharedRows) {
    if (!isShareableModule(r.module)) continue; // a stray row on a private module grants nothing
    const have = sharedBest.get(r.id);
    if (!have || RANK[r.permission] > RANK[have.permission]) sharedBest.set(r.id, r);
  }
  const order = (a: { module: string }, b: { module: string }) => INSTANCE_MODULES.indexOf(a.module as InstanceModule) - INSTANCE_MODULES.indexOf(b.module as InstanceModule);
  const toSummary = (r: (typeof ownRows)[number], permission: Access): InstanceSummary => ({
    id: r.id,
    module: r.module,
    name: r.name,
    owner: { id: r.ownerId, name: r.ownerName, email: r.ownerEmail },
    permission,
  });
  return {
    own: ownRows.sort(order).map((r) => toSummary(r, "owner")),
    shared: [...sharedBest.values()].sort(order).map((r) => toSummary(r, r.permission)),
  };
}

/** Ids of users who can see an instance (owner + grantees): e.g. whom to notify. */
export async function instanceAudience(db: Database, instanceId: string): Promise<string[]> {
  const [owner] = await db.select({ ownerId: moduleInstances.ownerId }).from(moduleInstances).where(eq(moduleInstances.id, instanceId));
  if (!owner) return [];
  const grantees = await db.select({ id: shares.granteeId }).from(shares).where(eq(shares.instanceId, instanceId));
  return [owner.ownerId, ...grantees.map((g) => g.id)];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
