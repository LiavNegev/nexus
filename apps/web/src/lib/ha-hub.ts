import "server-only";
import { HaLiveConnection } from "@panel/core/home-assistant/live";
import type { HaStateChange } from "@panel/core/home-assistant/client";
import type { HomeAssistantHandle } from "@panel/core/home-assistant/store";

/**
 * One WebSocket per Home Assistant instance, shared by all browsers watching it. Kept in
 * globalThis so dev-server reloads (and separately bundled route handlers) share it.
 * The connection logic (backoff, fan-out, idle close) lives in packages/core.
 */
const globalHubs = globalThis as typeof globalThis & { __nexusHaHubs?: Map<string, HaLiveConnection> };
const hubs = (globalHubs.__nexusHaHubs ??= new Map<string, HaLiveConnection>());

/** Subscribes to state changes of an instance. Returns the unsubscribe function. */
export function subscribeToHa(
  ha: HomeAssistantHandle,
  onChange: (change: HaStateChange, isHidden: (entityId: string) => boolean) => void,
  onEnd: () => void,
): () => void {
  let live = hubs.get(ha.instanceId);
  // A different fingerprint means URL or token changed: reconnect with the new token.
  if (live && (live.isStopped || live.fingerprint !== ha.client.fingerprint)) {
    live.close();
    live = undefined;
  }
  if (!live) {
    const created = new HaLiveConnection(ha.client);
    hubs.set(ha.instanceId, created);
    live = created;
  }
  const conn = live;
  return conn.subscribe((change) => onChange(change, (id) => conn.isExcluded(id)), onEnd);
}

/** Drops the shared connection (after the owner changed or removed the token). */
export function resetHub(instanceId: string) {
  hubs.get(instanceId)?.close();
  hubs.delete(instanceId);
}
