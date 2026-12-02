import type { HaState } from "../home-assistant/client";
import { SUFFIXES } from "./bambu";

export interface DiscoveredPrinter {
  entityPrefix: string;
  name: string;
}

const VALID_PREFIX = /^[a-z0-9_]{1,80}$/;

/**
 * Bambu printers in HA: every `sensor.<prefix>_print_status` (or `_print_progress`) marks a
 * printer; the prefix is what comes before the suffix. Name: the sensor's friendly name
 * without the trailing entity name, else the prefix.
 */
export function discoverPrinters(states: HaState[]): DiscoveredPrinter[] {
  const found = new Map<string, DiscoveredPrinter>();
  const suffixes = [...SUFFIXES.status, ...SUFFIXES.progress];
  for (const s of states) {
    if (!s.entity_id.startsWith("sensor.")) continue;
    const object = s.entity_id.slice("sensor.".length);
    const suffix = suffixes.find((x) => object.endsWith(`_${x}`));
    if (!suffix) continue;
    const entityPrefix = object.slice(0, -(suffix.length + 1));
    if (!VALID_PREFIX.test(entityPrefix)) continue;
    const friendly = typeof s.attributes?.friendly_name === "string" ? s.attributes.friendly_name : "";
    const label = suffix.replace(/_/g, " ");
    const name = friendly.toLowerCase().endsWith(label)
      ? friendly.slice(0, friendly.length - label.length).trim()
      : "";
    const existing = found.get(entityPrefix);
    if (!existing || (!existing.name || existing.name === entityPrefix) ) found.set(entityPrefix, { entityPrefix, name: name || entityPrefix });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
