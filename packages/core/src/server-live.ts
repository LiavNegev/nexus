import { readFile } from "node:fs/promises";
import { getContainerStats, type RawContainerStats } from "./docker";
import { containerRates, cpuPercent, parseCpuTimes, parseMemInfo, type CpuTimes } from "./server-metrics";

/**
 * Live CPU and memory readings (ADR-028). One sampler per subject (the host, or one container)
 * is shared by everybody watching it; it reads only while somebody does, and stores nothing.
 */

export interface LivePoint {
  t: number;
  cpu: number | null;
  mem: number | null;
}
export type LiveReader = () => Promise<Omit<LivePoint, "t">>;

export const LIVE_INTERVAL_MS = 2000;
/** The first point needs two readings; a shorter gap means the graph starts sooner. */
const FIRST_GAP_MS = 750;
export const LIVE_HISTORY_MS = 5 * 60_000;

/** The host. Inside a container /proc/stat and /proc/meminfo show the whole machine. */
export function hostReader(procDir = "/proc"): LiveReader {
  let previous: CpuTimes | null = null;
  return async () => {
    const [stat, meminfo] = await Promise.all([readFile(`${procDir}/stat`, "utf8"), readFile(`${procDir}/meminfo`, "utf8")]);
    const times = parseCpuTimes(stat);
    const cpu = previous && times ? cpuPercent(previous, times) : null;
    previous = times;
    return { cpu, mem: parseMemInfo(meminfo)?.used ?? null };
  };
}

/** One container, asked for by name so the graph goes on after an update replaced it. */
export function containerReader(name: string, read: (name: string) => Promise<RawContainerStats> = getContainerStats): LiveReader {
  let previous: RawContainerStats | undefined;
  return async () => {
    const current = await read(name).catch(() => undefined);
    // Docker answers with zeros for a container that is not running.
    const running = current && current.systemTotal > 0 ? current : undefined;
    const cpu = running ? containerRates(previous, running, 1).cpuPct : null;
    previous = running;
    return { cpu, mem: running?.memUsed ?? null };
  };
}

export class LiveSampler {
  private points: LivePoint[] = [];
  private readonly listeners = new Set<(point: LivePoint) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped at every start, so a reading that was under way when everybody left is dropped. */
  private run = 0;

  constructor(private readonly newReader: () => LiveReader) {}

  get listenerCount() {
    return this.listeners.size;
  }

  /** The last five minutes, as far as somebody was watching. */
  history(now = Date.now()): LivePoint[] {
    this.points = this.points.filter((point) => now - point.t <= LIVE_HISTORY_MS);
    return [...this.points];
  }

  subscribe(listener: (point: LivePoint) => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      if (this.listeners.delete(listener) && this.listeners.size === 0) this.stop();
    };
  }

  private start() {
    const run = ++this.run;
    const read = this.newReader();
    let first = true;
    const tick = async () => {
      const began = Date.now();
      const reading = await read().catch(() => ({ cpu: null, mem: null }));
      if (run !== this.run) return;
      // The first reading only sets the baseline for the CPU counters.
      if (!first) {
        const point = { t: began, ...reading };
        this.points.push(point);
        this.history(began);
        for (const listener of this.listeners) listener(point);
      }
      this.timer = setTimeout(tick, Math.max(100, (first ? FIRST_GAP_MS : LIVE_INTERVAL_MS) - (Date.now() - began)));
      first = false;
    };
    void tick();
  }

  private stop() {
    this.run++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
