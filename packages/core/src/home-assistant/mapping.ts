import type { HaArea, HaDevice, HaEntityRegistryEntry, HaState } from "./client";

/**
 * Pure mapping from Home Assistant data to the Nexus API shapes (contract: Room, Entity),
 * plus the action allow-list. No I/O here, so it is cheap to test.
 */

export type Access = "owner" | "edit" | "view";

export interface Entity {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  attributes: Record<string, unknown>;
  lastChanged: string;
  actions: string[];
}
export interface Room {
  id: string;
  name: string;
  haAreaId: string | null;
  sortOrder: number;
  hidden: boolean;
  entities: Entity[];
}
export type RoomOverrides = Record<string, { name?: string; sortOrder?: number; hidden?: boolean }>;

export const UNASSIGNED_ROOM_ID = "unassigned";
/** English fallback name; the UI shows its own translation unless the owner renamed it. */
export const UNASSIGNED_ROOM_NAME = "Unassigned";
const UNASSIGNED_SORT = 1000;

/**
 * Only these domains are shown (an allow-list, stricter than skipping noisy ones): it keeps
 * out update/sun/zone/person/device_tracker/automation/etc. Locations of people and
 * firmware noise do not belong on a shared panel.
 */
export const DISPLAY_DOMAINS = ["light", "switch", "fan", "cover", "climate", "media_player", "vacuum", "lock", "scene", "script", "button", "sensor", "binary_sensor"] as const;
const DOMAIN_ORDER = new Map<string, number>(DISPLAY_DOMAINS.map((d, i) => [d, i]));

/** Attributes sent to browsers, exactly as listed in the contract's Entity.attributes. */
export const ATTRIBUTE_ALLOW_LIST = [
  "unit_of_measurement",
  "brightness",
  "color_mode",
  "current_temperature",
  "temperature",
  "hvac_modes",
  "current_position",
  "device_class",
  "icon",
] as const;

export function domainOf(entityId: string): string {
  const dot = entityId.indexOf(".");
  return dot < 0 ? entityId : entityId.slice(0, dot);
}

export function pickAttributes(attributes: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!attributes) return out;
  for (const key of ATTRIBUTE_ALLOW_LIST) {
    const value = attributes[key];
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

// ----------------------------------------------------------------------- actions

export type ActionName =
  | "turn_on" | "turn_off" | "toggle" | "open_cover" | "close_cover" | "stop_cover" | "set_cover_position"
  | "set_temperature" | "set_hvac_mode" | "set_brightness" | "press" | "activate" | "lock" | "unlock"
  | "media_play_pause" | "start" | "return_to_base";

export const ACTION_NAMES: readonly ActionName[] = [
  "turn_on", "turn_off", "toggle", "open_cover", "close_cover", "stop_cover", "set_cover_position",
  "set_temperature", "set_hvac_mode", "set_brightness", "press", "activate", "lock", "unlock",
  "media_play_pause", "start", "return_to_base",
];

/** Actions only the instance owner may run (physical security). */
export const OWNER_ONLY_ACTIONS: readonly ActionName[] = ["lock", "unlock"];
export const isOwnerOnlyAction = (action: string) => (OWNER_ONLY_ACTIONS as readonly string[]).includes(action);

/** Which actions each domain may ever run. Anything else is rejected before HA is called. */
const DOMAIN_ACTIONS: Record<string, readonly ActionName[]> = {
  light: ["turn_on", "turn_off", "toggle", "set_brightness"],
  switch: ["turn_on", "turn_off", "toggle"],
  fan: ["turn_on", "turn_off", "toggle"],
  cover: ["open_cover", "close_cover", "stop_cover", "set_cover_position"],
  climate: ["set_temperature", "set_hvac_mode"],
  media_player: ["turn_on", "turn_off", "media_play_pause"],
  vacuum: ["start", "return_to_base"],
  lock: ["lock", "unlock"],
  scene: ["activate"],
  script: ["activate"],
  button: ["press"],
};

const feature = (attrs: Record<string, unknown>) => (typeof attrs.supported_features === "number" ? attrs.supported_features : null);
const has = (features: number | null, bit: number, whenUnknown = true) => (features === null ? whenUnknown : (features & bit) !== 0);

/** Actions that make sense for this entity's current capabilities (before access checks). */
export function capableActions(state: HaState): ActionName[] {
  const domain = domainOf(state.entity_id);
  const allowed = DOMAIN_ACTIONS[domain];
  if (!allowed) return [];
  const a = state.attributes ?? {};
  const f = feature(a);
  return allowed.filter((action) => {
    switch (action) {
      case "set_brightness": {
        const modes = Array.isArray(a.supported_color_modes) ? (a.supported_color_modes as unknown[]) : null;
        if (modes) return modes.some((m) => m !== "onoff" && m !== "unknown");
        return has(f, 1, a.brightness !== undefined);
      }
      case "open_cover": return has(f, 1);
      case "close_cover": return has(f, 2);
      case "set_cover_position": return has(f, 4, a.current_position !== undefined);
      case "stop_cover": return has(f, 8);
      case "set_temperature": return has(f, 1 | 2, a.temperature !== undefined);
      case "set_hvac_mode": return Array.isArray(a.hvac_modes) && a.hvac_modes.length > 0;
      case "start": return has(f, 8192);
      case "return_to_base": return has(f, 16);
      case "turn_on": return domain === "media_player" ? has(f, 128) : true;
      case "turn_off": return domain === "media_player" ? has(f, 256) : true;
      default: return true;
    }
  });
}

/** Actions the caller may run: nothing for view-only; lock/unlock only for the owner. */
export function actionsFor(state: HaState, access: Access): ActionName[] {
  if (access === "view") return [];
  return capableActions(state).filter((a) => access === "owner" || !isOwnerOnlyAction(a));
}

export type PlanResult =
  | { ok: true; domain: string; service: string; data: Record<string, unknown> }
  | { ok: false; error: "invalid_action" | "invalid_value" | "forbidden" };

const HVAC_MODE = /^[a-z_]{2,24}$/;

/**
 * Turns an allow-listed action into one HA service call. Validates the value ranges.
 * `state` (when known) also enforces the entity's capabilities, e.g. no brightness on a
 * plain on/off light and only listed HVAC modes.
 */
export function planAction(entityId: string, action: string, value: unknown, access: Access, state?: HaState): PlanResult {
  const domain = domainOf(entityId);
  const allowed = DOMAIN_ACTIONS[domain];
  if (!allowed || !(allowed as readonly string[]).includes(action)) return { ok: false, error: "invalid_action" };
  if (access === "view" || (isOwnerOnlyAction(action) && access !== "owner")) return { ok: false, error: "forbidden" };
  if (state && !capableActions(state).includes(action as ActionName)) return { ok: false, error: "invalid_action" };

  const base = { entity_id: entityId };
  const call = (service: string, extra: Record<string, unknown> = {}): PlanResult => ({ ok: true, domain, service, data: { ...base, ...extra } });

  switch (action as ActionName) {
    case "turn_on": case "turn_off": return call(action);
    case "toggle": return call("toggle");
    case "open_cover": return call("open_cover");
    case "close_cover": return call("close_cover");
    case "stop_cover": return call("stop_cover");
    case "set_cover_position":
      return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100 ? call("set_cover_position", { position: value }) : { ok: false, error: "invalid_value" };
    case "set_brightness":
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 255) return { ok: false, error: "invalid_value" };
      // brightness 0 means "off" in HA's light service; say it explicitly.
      return value === 0 ? call("turn_off") : call("turn_on", { brightness: value });
    case "set_temperature":
      return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? call("set_temperature", { temperature: value }) : { ok: false, error: "invalid_value" };
    case "set_hvac_mode": {
      if (typeof value !== "string" || !HVAC_MODE.test(value)) return { ok: false, error: "invalid_value" };
      const modes = state?.attributes?.hvac_modes;
      if (Array.isArray(modes) && !modes.includes(value)) return { ok: false, error: "invalid_value" };
      return call("set_hvac_mode", { hvac_mode: value });
    }
    case "press": return call("press");
    case "activate": return call("turn_on");
    case "lock": return call("lock");
    case "unlock": return call("unlock");
    case "media_play_pause": return call("media_play_pause");
    case "start": return call("start");
    case "return_to_base": return call("return_to_base");
  }
}

// ------------------------------------------------------------------------ entities

/** One HA state as a contract Entity; null when its domain is not shown. */
export function toEntity(state: HaState, access: Access): Entity | null {
  const domain = domainOf(state.entity_id);
  if (!DOMAIN_ORDER.has(domain)) return null;
  const friendly = state.attributes?.friendly_name;
  return {
    entityId: state.entity_id,
    domain,
    name: typeof friendly === "string" && friendly.trim() ? friendly : state.entity_id,
    state: String(state.state),
    attributes: pickAttributes(state.attributes),
    lastChanged: state.last_changed,
    actions: actionsFor(state, access),
  };
}

/** Entity ids the registry hides or disables (or that are diagnostic/config helpers). */
export function excludedEntityIds(entities: HaEntityRegistryEntry[], devices: HaDevice[] = []): Set<string> {
  const disabledDevices = new Set(devices.filter((d) => d.disabled_by).map((d) => d.id));
  const out = new Set<string>();
  for (const e of entities) {
    if (e.disabled_by || e.hidden_by || e.entity_category === "config" || e.entity_category === "diagnostic" || (e.device_id && disabledDevices.has(e.device_id))) {
      out.add(e.entity_id);
    }
  }
  return out;
}

export interface RoomInput {
  states: HaState[];
  areas: HaArea[];
  devices: HaDevice[];
  entities: HaEntityRegistryEntry[];
  overrides?: RoomOverrides;
  access: Access;
}

/** Rooms from HA areas + local overrides. An entity's own area wins over its device's. */
export function buildRooms({ states, areas, devices, entities, overrides = {}, access }: RoomInput): Room[] {
  const excluded = excludedEntityIds(entities, devices);
  const registry = new Map(entities.map((e) => [e.entity_id, e]));
  const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]));
  const areaIds = new Set(areas.map((a) => a.area_id));

  const buckets = new Map<string, Entity[]>();
  for (const state of states) {
    if (excluded.has(state.entity_id)) continue;
    const entity = toEntity(state, access);
    if (!entity) continue;
    const reg = registry.get(state.entity_id);
    const area = reg?.area_id || (reg?.device_id ? deviceArea.get(reg.device_id) : null) || null;
    const roomId = area && areaIds.has(area) ? area : UNASSIGNED_ROOM_ID;
    (buckets.get(roomId) ?? buckets.set(roomId, []).get(roomId)!).push(entity);
  }

  const byName = (a: string, b: string) => a.localeCompare(b, "en");
  const sortedAreas = [...areas].sort((a, b) => byName(a.name, b.name));
  const make = (id: string, name: string, haAreaId: string | null, defaultOrder: number): Room | null => {
    const list = buckets.get(id);
    if (!list?.length) return null;
    const o = overrides[id] ?? {};
    list.sort((a, b) => (DOMAIN_ORDER.get(a.domain)! - DOMAIN_ORDER.get(b.domain)!) || byName(a.name, b.name));
    return { id, name: o.name?.trim() || name, haAreaId, sortOrder: o.sortOrder ?? defaultOrder, hidden: o.hidden ?? false, entities: list };
  };

  const rooms = sortedAreas.map((a, i) => make(a.area_id, a.name, a.area_id, i)).filter((r): r is Room => r !== null);
  const unassigned = make(UNASSIGNED_ROOM_ID, UNASSIGNED_ROOM_NAME, null, UNASSIGNED_SORT);
  if (unassigned) rooms.push(unassigned);
  return rooms.sort((a, b) => a.sortOrder - b.sortOrder || byName(a.name, b.name));
}
