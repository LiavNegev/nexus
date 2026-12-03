import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, asc, desc, eq, inArray, max } from "drizzle-orm";
import { readableInstanceIds } from "../authz";

import { EMPTY_LAYOUT, moduleForBlock, sameLayout, validateLayout, type Layout, type Role } from "./layout";

const { spaces, spaceVersions, moduleInstances } = schema;

export interface SpaceCaller {
  id: string;
  role: Role;
}

export interface SpaceSummary {
  id: string;
  name: string;
  icon: string | null;
  sortOrder: number;
  currentVersion: number;
  updatedAt: string;
}

export interface Space extends SpaceSummary {
  /** The version `layout` belongs to (the current one unless an older one was asked for). */
  version: number;
  layout: Layout;
}

export type SpaceError = "not_found" | "version_conflict" | "invalid_layout" | "invalid_source";
export type SpaceResult = { ok: true; space: Space } | { ok: false; error: SpaceError; details?: string[] };

const summaryOf = (row: typeof spaces.$inferSelect): SpaceSummary => ({
  id: row.id,
  name: row.name,
  icon: row.icon,
  sortOrder: row.sortOrder,
  currentVersion: row.currentVersion,
  updatedAt: row.updatedAt.toISOString(),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Spaces are private: every query is scoped to the owner. */
export async function listSpaces(db: Database, ownerId: string): Promise<SpaceSummary[]> {
  const rows = await db.select().from(spaces).where(eq(spaces.ownerId, ownerId)).orderBy(asc(spaces.sortOrder), asc(spaces.createdAt));
  return rows.map(summaryOf);
}

export async function getSpace(db: Database, ownerId: string, id: string, version?: number): Promise<Space | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(spaces).where(and(eq(spaces.id, id), eq(spaces.ownerId, ownerId)));
  if (!row) return null;
  const wanted = version ?? row.currentVersion;
  const [v] = await db.select().from(spaceVersions).where(and(eq(spaceVersions.spaceId, id), eq(spaceVersions.version, wanted)));
  if (!v) return null;
  return { ...summaryOf(row), version: v.version, layout: v.layout as unknown as Layout };
}

/**
 * Every block's source must be an instance the caller can read and must be an instance of the
 * module the block type implies. Returns the offending block ids.
 */
async function checkSources(db: Database, callerId: string, layout: Layout): Promise<string[]> {
  const sourced = layout.blocks.filter((b) => moduleForBlock(b.type, b.config) !== null);
  const ids = sourced.map((b) => b.source?.instanceId).filter((id): id is string => !!id);
  if (!ids.length) return [];
  const readable = await readableInstanceIds(db, callerId, ids);
  const modules = new Map<string, string>();
  const rows = await db.select({ id: moduleInstances.id, module: moduleInstances.module }).from(moduleInstances).where(inArray(moduleInstances.id, [...readable]));
  for (const r of rows) modules.set(r.id, r.module);
  return sourced
    .filter((b) => {
      const id = b.source?.instanceId;
      return !id || !readable.has(id) || modules.get(id) !== moduleForBlock(b.type, b.config);
    })
    .map((b) => b.id);
}

type Checked = { ok: true; layout: Layout } | { ok: false; error: "invalid_layout" | "invalid_source"; details: string[] };

async function check(db: Database, caller: SpaceCaller, json: unknown): Promise<Checked> {
  const result = validateLayout(json, caller.role);
  if (!result.ok) return { ok: false, error: "invalid_layout", details: result.errors };
  const bad = await checkSources(db, caller.id, result.layout);
  if (bad.length) return { ok: false, error: "invalid_source", details: bad.map((id) => `block "${id}" has a source you cannot use`) };
  return { ok: true, layout: result.layout };
}

export async function createSpace(db: Database, caller: SpaceCaller, input: { name: string; icon?: string | null; layout?: unknown }): Promise<SpaceResult> {
  const checked = await check(db, caller, input.layout ?? EMPTY_LAYOUT);
  if (!checked.ok) return checked;
  const id = await db.transaction(async (tx) => {
    const [top] = await tx.select({ value: max(spaces.sortOrder) }).from(spaces).where(eq(spaces.ownerId, caller.id));
    const [row] = await tx
      .insert(spaces)
      .values({ ownerId: caller.id, name: input.name, icon: input.icon ?? null, sortOrder: (top?.value ?? -1) + 1, currentVersion: 1 })
      .returning({ id: spaces.id });
    await tx.insert(spaceVersions).values({ spaceId: row!.id, version: 1, layout: checked.layout as unknown as Record<string, unknown> });
    return row!.id;
  });
  const space = await getSpace(db, caller.id, id);
  return { ok: true, space: space! };
}

export interface SpaceSaveInput {
  baseVersion: number;
  layout: unknown;
  name?: string;
  icon?: string | null;
  sortOrder?: number;
}

/**
 * Saves a new version. `baseVersion` must be the current one (optimistic locking), so two
 * browsers (or the phone and the web) never silently overwrite each other.
 *
 * If the layout is identical to the current one, only name/icon/order change and no version
 * is created: renaming or reordering must not bloat history or fail because a share that one
 * of the blocks used was revoked meanwhile.
 */
export async function saveSpace(db: Database, caller: SpaceCaller, id: string, input: SpaceSaveInput): Promise<SpaceResult> {
  const current = await getSpace(db, caller.id, id);
  if (!current) return { ok: false, error: "not_found" };
  if (input.baseVersion !== current.currentVersion) return { ok: false, error: "version_conflict" };

  const unchanged = sameLayout(input.layout, current.layout);
  let layout = current.layout;
  if (!unchanged) {
    const checked = await check(db, caller, input.layout);
    if (!checked.ok) return checked;
    layout = checked.layout;
  }

  const outcome = await db.transaction(async (tx) => {
    // Lock the row so a concurrent save waits and then sees the bumped version.
    const [row] = await tx.select().from(spaces).where(and(eq(spaces.id, id), eq(spaces.ownerId, caller.id))).for("update");
    if (!row) return "not_found" as const;
    if (row.currentVersion !== input.baseVersion) return "version_conflict" as const;
    const version = unchanged ? row.currentVersion : row.currentVersion + 1;
    if (!unchanged) await tx.insert(spaceVersions).values({ spaceId: id, version, layout: layout as unknown as Record<string, unknown> });
    await tx
      .update(spaces)
      .set({
        currentVersion: version,
        updatedAt: new Date(),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      })
      .where(eq(spaces.id, id));
    return "ok" as const;
  });
  if (outcome !== "ok") return { ok: false, error: outcome };
  return { ok: true, space: (await getSpace(db, caller.id, id))! };
}

export async function deleteSpace(db: Database, ownerId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db.delete(spaces).where(and(eq(spaces.id, id), eq(spaces.ownerId, ownerId))).returning({ id: spaces.id });
  return rows.length > 0;
}

export async function listVersions(db: Database, ownerId: string, id: string): Promise<{ version: number; createdAt: string }[] | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select({ id: spaces.id }).from(spaces).where(and(eq(spaces.id, id), eq(spaces.ownerId, ownerId)));
  if (!row) return null;
  const rows = await db.select({ version: spaceVersions.version, createdAt: spaceVersions.createdAt }).from(spaceVersions).where(eq(spaceVersions.spaceId, id)).orderBy(desc(spaceVersions.version));
  return rows.map((r) => ({ version: r.version, createdAt: r.createdAt.toISOString() }));
}
