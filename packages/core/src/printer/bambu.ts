import type { components } from "../api/openapi.gen";
import type { HaState } from "../home-assistant/client";

export type PrinterStatus = components["schemas"]["PrinterStatus"];
export type PrinterAction = "pause" | "resume" | "stop";
export const PRINTER_ACTIONS: readonly PrinterAction[] = ["pause", "resume", "stop"];

/**
 * Entity name suffixes of the ha-bambulab integration, per field, in order of preference.
 * Entity ids look like `<domain>.<prefix>_<suffix>`. This is the ONE place to adjust when a
 * real installation names things differently.
 */
export const SUFFIXES = {
  status: ["print_status"],
  progress: ["print_progress"],
  remaining: ["remaining_time"],
  stage: ["current_stage"],
  layer: ["current_layer"],
  totalLayers: ["total_layer_count", "total_layers"],
  nozzle: ["nozzle_temperature", "nozzle"],
  nozzleTarget: ["target_nozzle_temperature", "target_nozzle", "nozzle_target_temperature"],
  bed: ["bed_temperature", "bed"],
  bedTarget: ["target_bed_temperature", "target_bed", "bed_target_temperature"],
  jobName: ["task_name", "subtask_name", "gcode_file", "print_name"],
  camera: ["camera", "chamber_camera"],
} as const;

/** AMS trays: `sensor.<prefix>_(ams_<n>_|ams_lite_)?tray_<slot>` (slot 1..4). */
const TRAY = /^(?:ams_[a-z0-9]+_|ams_)?tray_(\d)$/;

const UNKNOWN = new Set(["unavailable", "unknown", "", "none"]);

export function stateMap(states: HaState[]): Map<string, HaState> {
  return new Map(states.map((s) => [s.entity_id, s]));
}

function find(map: Map<string, HaState>, domain: string, prefix: string, suffixes: readonly string[]): HaState | undefined {
  for (const suffix of suffixes) {
    const found = map.get(`${domain}.${prefix}_${suffix}`);
    if (found) return found;
  }
  return undefined;
}

const usable = (s: HaState | undefined): s is HaState => !!s && !UNKNOWN.has(s.state.trim().toLowerCase());

function num(s: HaState | undefined): number | null {
  if (!usable(s)) return null;
  const n = Number(s.state);
  return Number.isFinite(n) ? n : null;
}

function int(s: HaState | undefined): number | null {
  const n = num(s);
  return n === null ? null : Math.round(n);
}

function text(s: HaState | undefined): string | null {
  return usable(s) ? s.state.trim() : null;
}

/** Remaining time in whole minutes; understands s, min and h units (default: minutes). */
function minutes(s: HaState | undefined): number | null {
  const n = num(s);
  if (n === null || n < 0) return null;
  const unit = String(s?.attributes?.unit_of_measurement ?? "min").trim().toLowerCase();
  if (unit === "h" || unit === "hr" || unit === "hrs" || unit === "hour" || unit === "hours") return Math.round(n * 60);
  if (unit === "s" || unit === "sec" || unit === "second" || unit === "seconds") return Math.round(n / 60);
  return Math.round(n);
}

/** `#RRGGBB`, `#RRGGBBAA`, `RRGGBBAA` or `#RGB` to `#rrggbb`; anything else to null. */
export function normalizeColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{8}$/.test(hex)) return `#${hex.slice(0, 6)}`;
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  return null;
}

export function mapPrintState(raw: string | undefined): PrinterStatus["state"] {
  switch ((raw ?? "").trim().toLowerCase()) {
    case "idle":
      return "idle";
    case "prepare":
    case "slicing":
    case "init":
      return "preparing";
    case "running":
      return "printing";
    case "pause":
    case "paused":
      return "paused";
    case "finish":
    case "finished":
      return "finished";
    case "failed":
      return "failed";
    case "unavailable":
    case "offline":
      return "offline";
    default:
      return "unknown";
  }
}

type AmsTray = PrinterStatus["ams"][number];

function trayOf(s: HaState, slot: number): AmsTray {
  const a = s.attributes ?? {};
  const remain = Number(a.remain ?? a.remaining ?? a.remaining_filament);
  const material = [a.type, a.name, a.material].find((v) => typeof v === "string" && v.trim() && !UNKNOWN.has(v.trim().toLowerCase()));
  const active = a.active === true || a.active === "true" || a.in_use === true;
  return {
    slot,
    color: normalizeColor(a.color),
    material: typeof material === "string" ? material.trim() : null,
    // Bambu reports -1 for "unknown" remaining.
    remainingPct: Number.isFinite(remain) && remain >= 0 && remain <= 100 ? remain : null,
    active,
  };
}

function amsTrays(states: HaState[], prefix: string): AmsTray[] {
  const head = `sensor.${prefix}_`;
  const bySlot = new Map<number, AmsTray>();
  for (const s of states) {
    if (!s.entity_id.startsWith(head)) continue;
    const m = TRAY.exec(s.entity_id.slice(head.length));
    if (!m) continue;
    const slot = Number(m[1]);
    if (slot >= 1 && slot <= 4 && !bySlot.has(slot)) bySlot.set(slot, trayOf(s, slot));
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

/** The printer's own control button for `action`, if it exists and is not unavailable. */
export function findControlButton(states: HaState[], prefix: string, action: PrinterAction): HaState | undefined {
  const button = stateMap(states).get(`button.${prefix}_${action}`);
  return button && button.state !== "unavailable" ? button : undefined;
}

/** The camera entity (domain `camera`) used for snapshots, if present and not unavailable. */
export function findCamera(states: HaState[], prefix: string): HaState | undefined {
  const map = stateMap(states);
  const named = find(map, "camera", prefix, SUFFIXES.camera);
  if (named && named.state !== "unavailable") return named;
  return states.find((s) => s.entity_id.startsWith(`camera.${prefix}_`) && s.state !== "unavailable");
}

export const emptyStatus = (): PrinterStatus => ({
  configured: false,
  source: "none",
  online: false,
  state: "unknown",
  jobName: null,
  progress: null,
  remainingMinutes: null,
  layer: null,
  temperatures: { nozzle: { current: null, target: null }, bed: { current: null, target: null } },
  ams: [],
  capabilities: { pause: false, resume: false, stop: false },
  camera: false,
  updatedAt: null,
});

/** Builds the contract's PrinterStatus from all HA states and the entity prefix. Pure. */
export function buildPrinterStatus(states: HaState[], entityPrefix: string): PrinterStatus {
  const map = stateMap(states);
  const g = (domain: string, key: keyof typeof SUFFIXES) => find(map, domain, entityPrefix, SUFFIXES[key]);

  const statusEntity = g("sensor", "status");
  const raw = statusEntity?.state.trim().toLowerCase();
  const state = statusEntity ? mapPrintState(raw) : "unknown";
  const online = !!statusEntity && raw !== "unavailable" && raw !== "offline";

  const progress = num(g("sensor", "progress"));
  const current = int(g("sensor", "layer"));
  const total = int(g("sensor", "totalLayers"));

  let newest: number | null = null;
  for (const s of states) {
    if (!/^[a-z_]+\./.test(s.entity_id) || !s.entity_id.split(".")[1]!.startsWith(`${entityPrefix}_`)) continue;
    const t = Date.parse(s.last_changed);
    if (Number.isFinite(t) && (newest === null || t > newest)) newest = t;
  }

  // Controls: the button must exist, and the printer must be in a state where it makes sense.
  const has = (a: PrinterAction) => !!findControlButton(states, entityPrefix, a);
  const capabilities = {
    pause: has("pause") && state === "printing",
    resume: has("resume") && state === "paused",
    stop: has("stop") && (state === "printing" || state === "paused"),
  };

  return {
    configured: true,
    source: "home_assistant",
    online,
    state,
    jobName: text(g("sensor", "jobName")),
    progress: progress === null ? null : Math.min(100, Math.max(0, progress)),
    remainingMinutes: minutes(g("sensor", "remaining")),
    layer: current !== null && total !== null ? { current, total } : null,
    temperatures: {
      nozzle: { current: num(g("sensor", "nozzle")), target: num(g("sensor", "nozzleTarget")) },
      bed: { current: num(g("sensor", "bed")), target: num(g("sensor", "bedTarget")) },
    },
    ams: amsTrays(states, entityPrefix),
    capabilities,
    camera: !!findCamera(states, entityPrefix),
    updatedAt: newest === null ? null : new Date(newest).toISOString(),
  };
}
