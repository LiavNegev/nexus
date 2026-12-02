import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "../crypto";
import { ownInstance } from "../authz";
import { createHaClient, HaError, validateHaUrl, type HaClient, type HaState } from "./client";
import {
  buildRooms,
  planAction,
  toEntity,
  type Access,
  type Entity,
  type Room,
  type RoomOverrides,
} from "./mapping";

const { moduleInstances, integrationSecrets } = schema;
const TOKEN_KIND = "ha_token";

export type ConnectionStatus = "not_configured" | "connected" | "unreachable" | "unauthorized";

/** Contract: HaConnection. Never contains the token. */
export interface HaConnection {
  configured: boolean;
  url: string | null;
  status: ConnectionStatus;
  haVersion: string | null;
  lastError: string | null;
}

interface Settings {
  url?: string;
  rooms?: RoomOverrides;
  status?: ConnectionStatus;
  haVersion?: string | null;
  lastError?: string | null;
  [key: string]: unknown;
}

async function loadInstance(db: Database, ownerId: string) {
  const { instanceId } = await ownInstance(db, ownerId, "smartHome");
  const [row] = await db.select({ settings: moduleInstances.settings }).from(moduleInstances).where(eq(moduleInstances.id, instanceId));
  return { instanceId, settings: (row?.settings ?? {}) as Settings };
}

async function writeSettings(db: Database, instanceId: string, settings: Settings) {
  await db.update(moduleInstances).set({ settings }).where(eq(moduleInstances.id, instanceId));
}

async function readToken(db: Database, instanceId: string): Promise<string | null> {
  const [row] = await db
    .select({ valueEnc: integrationSecrets.valueEnc })
    .from(integrationSecrets)
    .where(and(eq(integrationSecrets.instanceId, instanceId), eq(integrationSecrets.kind, TOKEN_KIND)));
  return row ? decryptSecret(row.valueEnc) : null;
}

export interface HomeAssistantHandle {
  client: HaClient;
  url: string;
  instanceId: string;
  /** All entity states (REST). */
  getStates(): Promise<HaState[]>;
  /** Calls one HA service, e.g. callService("light", "turn_on", { entity_id }). */
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<HaState[]>;
}

/**
 * The owner's Home Assistant, or null when not connected. Reused by other modules (the
 * printer reads Bambu entities through this) so there is one place that holds the token.
 * Pass the OWNER's id (`access.ownerId`), never the caller's.
 */
export async function getHomeAssistantForOwner(db: Database, ownerId: string): Promise<HomeAssistantHandle | null> {
  const { instanceId, settings } = await loadInstance(db, ownerId);
  if (!settings.url) return null;
  const token = await readToken(db, instanceId);
  if (!token) return null;
  const client = createHaClient({ url: settings.url, token });
  return {
    client,
    url: client.url,
    instanceId,
    getStates: () => client.getStates(),
    callService: (domain, service, data) => client.callService(domain, service, data),
  };
}

function statusOf(error: unknown): { status: ConnectionStatus; lastError: string } {
  const code = error instanceof HaError ? error.code : "ha_unreachable";
  return { status: code === "ha_unauthorized" ? "unauthorized" : "unreachable", lastError: code };
}

/**
 * Connection state without the token. With `check`, asks HA right now (short timeout) and
 * remembers the result; without it, returns what was last seen (cheap, for page loads).
 */
export async function getConnection(db: Database, ownerId: string, options: { check?: boolean } = {}): Promise<HaConnection> {
  const { instanceId, settings } = await loadInstance(db, ownerId);
  const token = settings.url ? await readToken(db, instanceId) : null;
  if (!settings.url || !token) return { configured: false, url: null, status: "not_configured", haVersion: null, lastError: null };

  let next: Pick<Settings, "status" | "haVersion" | "lastError"> = {
    status: settings.status ?? "unreachable",
    haVersion: settings.haVersion ?? null,
    lastError: settings.lastError ?? null,
  };
  if (options.check) {
    const client = createHaClient({ url: settings.url, token, timeoutMs: 4000 });
    try {
      await client.ping();
      next = { status: "connected", haVersion: (await client.getVersion()) ?? settings.haVersion ?? null, lastError: null };
    } catch (error) {
      next = { ...statusOf(error), haVersion: settings.haVersion ?? null };
    }
    if (next.status !== settings.status || next.lastError !== (settings.lastError ?? null) || next.haVersion !== (settings.haVersion ?? null)) {
      await writeSettings(db, instanceId, { ...settings, ...next });
    }
  }
  return { configured: true, url: settings.url, status: next.status!, haVersion: next.haVersion ?? null, lastError: next.lastError ?? null };
}

export type SaveResult = { ok: true; connection: HaConnection } | { ok: false; error: "invalid_url" };

/**
 * Owner only. Tests URL + token with GET /api/ BEFORE saving anything: a HaError
 * (`ha_unreachable` / `ha_unauthorized`) is thrown and nothing is stored when it fails.
 */
export async function saveConnection(db: Database, ownerId: string, input: { url: string; token: string }): Promise<SaveResult> {
  const checked = validateHaUrl(input.url);
  if (!checked.ok) return { ok: false, error: "invalid_url" };
  const client = createHaClient({ url: checked.url, token: input.token });
  await client.ping();
  const haVersion = await client.getVersion();

  const { instanceId, settings } = await loadInstance(db, ownerId);
  const valueEnc = encryptSecret(input.token);
  await db
    .insert(integrationSecrets)
    .values({ instanceId, kind: TOKEN_KIND, valueEnc })
    .onConflictDoUpdate({ target: [integrationSecrets.instanceId, integrationSecrets.kind], set: { valueEnc, updatedAt: new Date() } });
  await writeSettings(db, instanceId, { ...settings, url: checked.url, status: "connected", haVersion, lastError: null });
  return { ok: true, connection: { configured: true, url: checked.url, status: "connected", haVersion, lastError: null } };
}

/** Owner only. Removes URL and token; keeps the room overrides (harmless, reused on reconnect). */
export async function deleteConnection(db: Database, ownerId: string): Promise<void> {
  const { instanceId, settings } = await loadInstance(db, ownerId);
  await db.delete(integrationSecrets).where(and(eq(integrationSecrets.instanceId, instanceId), eq(integrationSecrets.kind, TOKEN_KIND)));
  const { url: _url, status: _s, haVersion: _v, lastError: _e, ...rest } = settings;
  await writeSettings(db, instanceId, rest);
}

/** Rooms with entities and current state. `[]` when Home Assistant is not connected. */
export async function getRooms(db: Database, ownerId: string, access: Access): Promise<Room[]> {
  const ha = await getHomeAssistantForOwner(db, ownerId);
  if (!ha) return [];
  const { settings } = await loadInstance(db, ownerId);
  const snapshot = await ha.client.fetchSnapshot();
  return buildRooms({ ...snapshot, overrides: settings.rooms ?? {}, access });
}

export interface RoomPatch {
  /** null (or empty) removes the rename. */
  name?: string | null;
  sortOrder?: number;
  hidden?: boolean;
}

/** Local override only; nothing is written to Home Assistant. null = no such room. */
export async function updateRoomOverride(db: Database, ownerId: string, access: Access, roomId: string, patch: RoomPatch): Promise<Room | null> {
  const before = await getRooms(db, ownerId, access);
  if (!before.some((r) => r.id === roomId)) return null;
  const { instanceId, settings } = await loadInstance(db, ownerId);
  const rooms: RoomOverrides = { ...(settings.rooms ?? {}) };
  const entry = { ...(rooms[roomId] ?? {}) };
  if (patch.name !== undefined) {
    const name = patch.name?.trim();
    if (name) entry.name = name;
    else delete entry.name;
  }
  if (patch.sortOrder !== undefined) entry.sortOrder = patch.sortOrder;
  if (patch.hidden !== undefined) entry.hidden = patch.hidden;
  rooms[roomId] = entry;
  await writeSettings(db, instanceId, { ...settings, rooms });
  return (await getRooms(db, ownerId, access)).find((r) => r.id === roomId) ?? null;
}

export type ActionResult =
  | { ok: true; entity: Entity }
  | { ok: false; error: "invalid_entity" | "invalid_action" | "invalid_value" | "forbidden" | "not_found" | "not_configured" };

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

/**
 * Runs one allow-listed action. Looks up the entity first so capabilities (brightness,
 * HVAC modes ...) are checked against what HA says it supports. HA failures are thrown
 * as HaError (`ha_unreachable` / `ha_unauthorized` / `ha_rejected`).
 */
export async function runAction(db: Database, ownerId: string, access: Access, entityId: string, action: string, value: unknown): Promise<ActionResult> {
  if (!ENTITY_ID.test(entityId) || entityId.length > 255) return { ok: false, error: "invalid_entity" };
  const ha = await getHomeAssistantForOwner(db, ownerId);
  if (!ha) return { ok: false, error: "not_configured" };
  const before = await ha.client.getState(entityId);
  if (!before) return { ok: false, error: "not_found" };
  const plan = planAction(entityId, action, value, access, before);
  if (!plan.ok) return plan;
  const changed = await ha.callService(plan.domain, plan.service, plan.data);
  const after = changed.find((s) => s.entity_id === entityId) ?? (await ha.client.getState(entityId)) ?? before;
  const entity = toEntity(after, access);
  return entity ? { ok: true, entity } : { ok: false, error: "not_found" };
}
