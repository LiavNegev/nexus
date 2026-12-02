import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, eq } from "drizzle-orm";
import { ownInstance } from "../authz";
import { decryptSecret } from "../crypto";
import { HaError } from "../home-assistant/client";
import { getHomeAssistantForOwner } from "../home-assistant/store";
import { buildPrinterStatus, emptyStatus, findCamera, findControlButton, type PrinterAction, type PrinterStatus } from "./bambu";
import { discoverPrinters, type DiscoveredPrinter } from "./discover";

const { moduleInstances, integrationSecrets } = schema;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const CAMERA_TIMEOUT_MS = 10_000;

interface PrinterSettings {
  entityPrefix?: string;
  [key: string]: unknown;
}

async function loadSettings(db: Database, ownerId: string) {
  const { instanceId } = await ownInstance(db, ownerId, "printer");
  const [row] = await db.select({ settings: moduleInstances.settings }).from(moduleInstances).where(eq(moduleInstances.id, instanceId));
  return { instanceId, settings: (row?.settings ?? {}) as PrinterSettings };
}

async function configured(db: Database, ownerId: string) {
  const { settings } = await loadSettings(db, ownerId);
  const prefix = typeof settings.entityPrefix === "string" && settings.entityPrefix ? settings.entityPrefix : null;
  if (!prefix) return null;
  const ha = await getHomeAssistantForOwner(db, ownerId);
  return ha ? { prefix, ha } : null;
}

/** Not configured (no prefix saved or Home Assistant not connected) is a normal state, not an error. HaError propagates. */
export async function getPrinterStatus(db: Database, ownerId: string): Promise<PrinterStatus> {
  const c = await configured(db, ownerId);
  if (!c) return emptyStatus();
  return buildPrinterStatus(await c.ha.getStates(), c.prefix);
}

export async function discoverForOwner(db: Database, ownerId: string): Promise<DiscoveredPrinter[]> {
  const ha = await getHomeAssistantForOwner(db, ownerId);
  if (!ha) return [];
  return discoverPrinters(await ha.getStates());
}

export type SaveSettingsResult = { ok: true; status: PrinterStatus } | { ok: false; error: "ha_not_connected" | "printer_not_found" };

/** Owner only. Stores the prefix after checking it exists in the owner's HA. Changes nothing in HA or on the printer. */
export async function savePrinterSettings(db: Database, ownerId: string, entityPrefix: string): Promise<SaveSettingsResult> {
  const ha = await getHomeAssistantForOwner(db, ownerId);
  if (!ha) return { ok: false, error: "ha_not_connected" };
  const states = await ha.getStates();
  if (!discoverPrinters(states).some((p) => p.entityPrefix === entityPrefix)) return { ok: false, error: "printer_not_found" };
  const { instanceId, settings } = await loadSettings(db, ownerId);
  await db.update(moduleInstances).set({ settings: { ...settings, entityPrefix } }).where(eq(moduleInstances.id, instanceId));
  return { ok: true, status: buildPrinterStatus(states, entityPrefix) };
}

export type ActionResult = { ok: true; status: PrinterStatus } | { ok: false; error: "capability_unavailable" };

/**
 * Presses the printer's own Pause/Resume/Stop button entity, after re-checking the
 * capability on fresh state. This is the only write to Home Assistant this module does.
 */
export async function runPrinterAction(db: Database, ownerId: string, action: PrinterAction): Promise<ActionResult> {
  const c = await configured(db, ownerId);
  if (!c) return { ok: false, error: "capability_unavailable" };
  const states = await c.ha.getStates();
  const before = buildPrinterStatus(states, c.prefix);
  const button = findControlButton(states, c.prefix, action);
  if (!before.capabilities[action] || !button) return { ok: false, error: "capability_unavailable" };
  await c.ha.callService("button", "press", { entity_id: button.entity_id });
  return { ok: true, status: buildPrinterStatus(await c.ha.getStates(), c.prefix) };
}

export interface CameraImage {
  bytes: Uint8Array;
  contentType: string;
}

/** Latest snapshot through HA's camera proxy, or null when the printer has no camera. The token stays on the server. */
export async function getCameraSnapshot(db: Database, ownerId: string): Promise<CameraImage | null> {
  const c = await configured(db, ownerId);
  if (!c) return null;
  const camera = findCamera(await c.ha.getStates(), c.prefix);
  if (!camera) return null;

  const [secret] = await db
    .select({ valueEnc: integrationSecrets.valueEnc })
    .from(integrationSecrets)
    .where(and(eq(integrationSecrets.instanceId, c.ha.instanceId), eq(integrationSecrets.kind, "ha_token")));
  if (!secret) return null;

  let response: Response;
  try {
    response = await fetch(`${c.ha.url}/api/camera_proxy/${encodeURIComponent(camera.entity_id)}`, {
      headers: { authorization: `Bearer ${decryptSecret(secret.valueEnc)}` },
      redirect: "manual",
      signal: AbortSignal.timeout(CAMERA_TIMEOUT_MS),
    });
  } catch {
    throw new HaError("ha_unreachable");
  }
  if (response.status === 401 || response.status === 403) throw new HaError("ha_unauthorized");
  if (response.status === 404) return null;
  if (!response.ok) throw new HaError("ha_unreachable", String(response.status));
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) throw new HaError("ha_unreachable", "not an image");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) throw new HaError("ha_unreachable", "bad image");
  return { bytes, contentType };
}
