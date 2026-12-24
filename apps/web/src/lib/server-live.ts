import "server-only";
import { containerReader, hostReader, LiveSampler, type LivePoint } from "@panel/core/server-live";

/** One sampler per subject for the whole process; on globalThis because Next bundles routes separately. */
const shared = globalThis as typeof globalThis & { __nexusLive?: Map<string, LiveSampler> };
const samplers = (shared.__nexusLive ??= new Map<string, LiveSampler>());

const MAX_LISTENERS = 40;
const HOST = "";

/** Starts watching; null when too many are open already. `container` null = the host. */
export function watchLive(container: string | null, onPoint: (point: LivePoint) => void): { history: LivePoint[]; stop: () => void } | null {
  let total = 0;
  for (const [key, sampler] of samplers) {
    total += sampler.listenerCount;
    // Nobody watches and nothing recent is left: forget it.
    if (sampler.listenerCount === 0 && sampler.history().length === 0) samplers.delete(key);
  }
  if (total >= MAX_LISTENERS) return null;
  const key = container ?? HOST;
  let sampler = samplers.get(key);
  if (!sampler) samplers.set(key, (sampler = new LiveSampler(() => (container === null ? hostReader() : containerReader(container)))));
  return { history: sampler.history(), stop: sampler.subscribe(onPoint) };
}
