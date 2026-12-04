import { and, asc, eq, isNull, ne } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { SharePermission } from "@panel/db/schema";
import { isShareableModule, listInstances, type InstanceModule, type InstanceSummary, type ShareableModule } from "./authz";
import { getModule } from "./modules";
import { getTaskLists } from "./tasks-store";

/**
 * Shares of module instances (ADR-003, ADR-022). A share names an item: null = the whole
 * instance, else one calendar id or one Google task list id. Callers must already have checked
 * who may manage (owner only); this file checks what can be shared and what the item is.
 */

const { moduleInstances, shares, user, calendars } = schema;

export interface UserRef {
  id: string;
  name: string;
  email: string;
}

export interface ShareView {
  id: string;
  instanceId: string;
  itemKey: string | null;
  itemName: string | null;
  grantee: UserRef;
  permission: SharePermission;
  createdAt: string;
}

export interface ShareItem {
  key: string;
  name: string;
}

/** The items of an owner's instance that can be shared one by one. Empty for modules shared whole. */
export async function listShareItems(db: Database, ownerId: string, module: InstanceModule): Promise<ShareItem[]> {
  if (module === "calendar") {
    const rows = await db.select({ id: calendars.id, name: calendars.name, isPrimary: calendars.isPrimary }).from(calendars).where(eq(calendars.userId, ownerId)).orderBy(asc(calendars.name));
    return rows.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((r) => ({ key: r.id, name: r.name }));
  }
  if (module === "tasks") {
    // Google not connected (or the call fails): nothing can be picked, which is the right answer.
    try {
      return (await getTaskLists(db, ownerId)).lists.map((l) => ({ key: l.id, name: l.title }));
    } catch {
      return [];
    }
  }
  return [];
}

/** key → name for the items of one owner's module; used to label shares. */
async function itemNames(db: Database, ownerId: string, module: InstanceModule): Promise<Map<string, string>> {
  return new Map((await listShareItems(db, ownerId, module)).map((i) => [i.key, i.name]));
}

type NameCache = Map<string, Promise<Map<string, string>>>;
const namesFor = (db: Database, cache: NameCache, ownerId: string, module: InstanceModule) => {
  const key = `${ownerId}:${module}`;
  let hit = cache.get(key);
  if (!hit) cache.set(key, (hit = itemNames(db, ownerId, module)));
  return hit;
};

const shareColumns = {
  id: shares.id,
  instanceId: shares.instanceId,
  itemKey: shares.itemKey,
  permission: shares.permission,
  createdAt: shares.createdAt,
  granteeId: user.id,
  granteeName: user.name,
  granteeEmail: user.email,
  ownerId: moduleInstances.ownerId,
  module: moduleInstances.module,
};

type ShareRow = { id: string; instanceId: string; itemKey: string | null; permission: SharePermission; createdAt: Date; granteeId: string; granteeName: string; granteeEmail: string; ownerId: string; module: InstanceModule };

async function toViews(db: Database, rows: ShareRow[]): Promise<ShareView[]> {
  const cache: NameCache = new Map();
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      instanceId: r.instanceId,
      itemKey: r.itemKey,
      itemName: r.itemKey === null ? null : ((await namesFor(db, cache, r.ownerId, r.module)).get(r.itemKey) ?? null),
      permission: r.permission,
      createdAt: r.createdAt.toISOString(),
      grantee: { id: r.granteeId, name: r.granteeName, email: r.granteeEmail },
    })),
  );
}

const baseQuery = (db: Database) =>
  db.select(shareColumns).from(shares).innerJoin(user, eq(user.id, shares.granteeId)).innerJoin(moduleInstances, eq(moduleInstances.id, shares.instanceId));

async function getShare(db: Database, instanceId: string, shareId: string): Promise<ShareView | null> {
  if (!UUID.test(shareId)) return null;
  const rows = await baseQuery(db).where(and(eq(shares.id, shareId), eq(shares.instanceId, instanceId))).limit(1);
  return (await toViews(db, rows))[0] ?? null;
}

export async function listShares(db: Database, instanceId: string): Promise<ShareView[]> {
  return toViews(db, await baseQuery(db).where(eq(shares.instanceId, instanceId)).orderBy(asc(shares.createdAt)));
}

export type CreateShareResult = { ok: true; share: ShareView; replaced: boolean } | { ok: false; error: "self" | "unknown_user" | "not_shareable" | "invalid_item" };

/**
 * One share per (instance, item, grantee): sharing the same item with the same person again
 * replaces the permission. `itemKey` must be one of the owner's own items (or null for the whole
 * instance, which is the only choice for shopping and the smart home).
 */
export async function createShare(
  db: Database,
  input: { instanceId: string; ownerId: string; granteeId: string; permission: SharePermission; itemKey?: string | null },
): Promise<CreateShareResult> {
  const [instance] = await db.select({ module: moduleInstances.module }).from(moduleInstances).where(and(eq(moduleInstances.id, input.instanceId), eq(moduleInstances.ownerId, input.ownerId))).limit(1);
  if (!instance || !isShareableModule(instance.module)) return { ok: false, error: "not_shareable" };
  const module = instance.module;
  if (input.granteeId === input.ownerId) return { ok: false, error: "self" };
  const [grantee] = await db.select({ id: user.id }).from(user).where(eq(user.id, input.granteeId)).limit(1);
  if (!grantee) return { ok: false, error: "unknown_user" };

  const itemKey = input.itemKey ?? null;
  if (itemKey !== null && !(await listShareItems(db, input.ownerId, module)).some((i) => i.key === itemKey)) {
    return { ok: false, error: "invalid_item" };
  }

  const same = and(eq(shares.instanceId, input.instanceId), eq(shares.granteeId, input.granteeId), itemKey === null ? isNull(shares.itemKey) : eq(shares.itemKey, itemKey));
  const [existing] = await db.select({ id: shares.id }).from(shares).where(same).limit(1);
  let id: string;
  if (existing) {
    await db.update(shares).set({ permission: input.permission }).where(eq(shares.id, existing.id));
    id = existing.id;
  } else {
    const [row] = await db.insert(shares).values({ instanceId: input.instanceId, itemKey, granteeId: input.granteeId, permission: input.permission }).returning({ id: shares.id });
    if (!row) throw new Error("share insert returned no row");
    id = row.id;
  }
  const share = await getShare(db, input.instanceId, id);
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
): Promise<{ granteeId: string; ownerId: string; module: InstanceModule; itemKey: string | null; permission: SharePermission } | null> {
  if (!UUID.test(instanceId) || !UUID.test(shareId)) return null;
  const [row] = await db
    .select({ granteeId: shares.granteeId, ownerId: moduleInstances.ownerId, module: moduleInstances.module, itemKey: shares.itemKey, permission: shares.permission })
    .from(shares)
    .innerJoin(moduleInstances, eq(moduleInstances.id, shares.instanceId))
    .where(and(eq(shares.id, shareId), eq(shares.instanceId, instanceId)))
    .limit(1);
  if (!row || (row.ownerId !== callerId && row.granteeId !== callerId)) return null;
  await db.delete(shares).where(eq(shares.id, shareId));
  return row;
}

export interface SharedWithMe {
  shareId: string;
  instanceId: string;
  module: ShareableModule;
  itemKey: string | null;
  itemName: string | null;
  owner: UserRef;
  permission: SharePermission;
  createdAt: string;
  href: string;
}

export interface SharedByMe {
  shareId: string;
  instanceId: string;
  module: ShareableModule;
  itemKey: string | null;
  itemName: string | null;
  grantee: UserRef;
  permission: SharePermission;
  createdAt: string;
}

/** The page that shows a share: the module page with ?instance= (and the task list where the page can open one). */
export function shareHref(module: InstanceModule, instanceId: string, itemKey: string | null): string {
  const base = `${getModule(module)?.href ?? "/"}?instance=${instanceId}`;
  return module === "tasks" && itemKey ? `${base}&list=${encodeURIComponent(itemKey)}` : base;
}

/** The Shared area (GET /sharing): everything shared with the caller, and everything the caller shared. */
export async function getSharingOverview(db: Database, callerId: string): Promise<{ sharedWithMe: SharedWithMe[]; sharedByMe: SharedByMe[] }> {
  const cache: NameCache = new Map();
  const owner = { id: user.id, name: user.name, email: user.email };
  const withMeRows = await db
    .select({ id: shares.id, instanceId: shares.instanceId, itemKey: shares.itemKey, permission: shares.permission, createdAt: shares.createdAt, module: moduleInstances.module, ownerId: owner.id, ownerName: owner.name, ownerEmail: owner.email })
    .from(shares)
    .innerJoin(moduleInstances, eq(moduleInstances.id, shares.instanceId))
    .innerJoin(user, eq(user.id, moduleInstances.ownerId))
    .where(eq(shares.granteeId, callerId))
    .orderBy(asc(shares.createdAt));
  const sharedWithMe: SharedWithMe[] = [];
  for (const r of withMeRows) {
    if (!isShareableModule(r.module)) continue;
    sharedWithMe.push({
      shareId: r.id,
      instanceId: r.instanceId,
      module: r.module,
      itemKey: r.itemKey,
      itemName: r.itemKey === null ? null : ((await namesFor(db, cache, r.ownerId, r.module)).get(r.itemKey) ?? null),
      owner: { id: r.ownerId, name: r.ownerName, email: r.ownerEmail },
      permission: r.permission,
      createdAt: r.createdAt.toISOString(),
      href: shareHref(r.module, r.instanceId, r.itemKey),
    });
  }
  const byMeRows = await baseQuery(db).where(eq(moduleInstances.ownerId, callerId)).orderBy(asc(shares.createdAt));
  const sharedByMe = (await toViews(db, byMeRows))
    .map((v, i) => ({ v, module: byMeRows[i]!.module }))
    .filter((x): x is { v: ShareView; module: ShareableModule } => isShareableModule(x.module))
    .map(({ v, module }) => ({ shareId: v.id, instanceId: v.instanceId, module, itemKey: v.itemKey, itemName: v.itemName, grantee: v.grantee, permission: v.permission, createdAt: v.createdAt }));
  return { sharedWithMe, sharedByMe };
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
