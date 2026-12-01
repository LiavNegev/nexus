import type { ContainerInfo, RawContainerStats } from "./docker";

// Pure calculations for the server module: parsing /proc files, turning
// cumulative counters into rates, and deciding what counts as a problem.

export const HOST_STATE_KEY = "server.host";

/** What the worker publishes about the host for the web app to read. */
export interface HostState {
  sampledAt: string;
  cpuPct: number | null;
  cpuCount: number;
  memUsed: number | null;
  memTotal: number | null;
  load1: number | null;
  tempC: number | null;
  uptimeS: number | null;
  disks: DiskUsage[];
  dockerOk: boolean;
}

export interface CpuTimes {
  idle: number;
  total: number;
}

/** Parses the aggregate "cpu" line of /proc/stat. */
export function parseCpuTimes(procStat: string): CpuTimes | null {
  const line = procStat.split("\n").find((l) => l.startsWith("cpu "));
  if (!line) return null;
  const values = line.trim().split(/\s+/).slice(1).map(Number);
  if (values.length < 5 || values.some(Number.isNaN)) return null;
  // user nice system idle iowait irq softirq steal (guest times are already inside user)
  const total = values.slice(0, 8).reduce((sum, v) => sum + v, 0);
  const idle = (values[3] ?? 0) + (values[4] ?? 0);
  return { idle, total };
}

export function cpuPercent(previous: CpuTimes, current: CpuTimes): number | null {
  const total = current.total - previous.total;
  if (total <= 0) return null;
  const busy = total - (current.idle - previous.idle);
  return clamp((busy / total) * 100, 0, 100);
}

export interface MemInfo {
  total: number;
  used: number;
}

/** Parses /proc/meminfo. "Used" excludes cache the kernel can reclaim. */
export function parseMemInfo(meminfo: string): MemInfo | null {
  const read = (key: string) => {
    const match = new RegExp(`^${key}:\\s+(\\d+) kB`, "m").exec(meminfo);
    return match ? Number(match[1]) * 1024 : null;
  };
  const total = read("MemTotal");
  const available = read("MemAvailable");
  if (total === null || available === null) return null;
  return { total, used: total - available };
}

export interface ContainerRates {
  cpuPct: number | null;
  netRx: number | null;
  netTx: number | null;
}

/** Rates between two readings taken `seconds` apart. */
export function containerRates(
  previous: RawContainerStats | undefined,
  current: RawContainerStats,
  seconds: number,
): ContainerRates {
  if (!previous || seconds <= 0) return { cpuPct: null, netRx: null, netTx: null };
  const cpuDelta = current.cpuTotal - previous.cpuTotal;
  const systemDelta = current.systemTotal - previous.systemTotal;
  // Counters reset when a container restarts; skip that reading.
  const cpuPct = cpuDelta >= 0 && systemDelta > 0 ? (cpuDelta / systemDelta) * current.onlineCpus * 100 : null;
  const rate = (now: number, before: number) => (now >= before ? (now - before) / seconds : null);
  return { cpuPct, netRx: rate(current.netRx, previous.netRx), netTx: rate(current.netTx, previous.netTx) };
}

export interface DiskUsage {
  label: string;
  total: number;
  used: number;
  /**
   * The entry shows the system disk instead of its own: the disk was not mounted when the
   * worker started (Docker came up before it at boot), so the numbers are not that disk's.
   */
  notMounted?: boolean;
}

export interface Problem {
  /** Stable identity, so one ongoing problem produces one notification. */
  key: string;
  /** Translation key under `notifications.kinds`. */
  kind: string;
  severity: "warning" | "critical";
  params: Record<string, string | number>;
  link: string;
}

// 137 (SIGKILL) and 143 (SIGTERM) are what a deliberate `docker stop` leaves behind.
const QUIET_EXIT_CODES = new Set([0, 137, 143]);
export const RESTART_LOOP_THRESHOLD = 3;
const DISK_WARNING_PCT = 90;
const DISK_CRITICAL_PCT = 97;

export function detectProblems(
  containers: Pick<ContainerInfo, "name" | "state" | "health" | "exitCode" | "oomKilled">[],
  disks: DiskUsage[],
  /** Restarts counted for each container over the recent window. */
  recentRestarts: ReadonlyMap<string, number>,
): Problem[] {
  const problems: Problem[] = [];
  for (const c of containers) {
    const link = `/server/${encodeURIComponent(c.name)}`;
    if (c.state === "exited" && c.oomKilled) {
      problems.push({ key: `oom:${c.name}`, kind: "server.containerOom", severity: "critical", params: { name: c.name }, link });
    } else if ((c.state === "exited" || c.state === "dead") && !QUIET_EXIT_CODES.has(c.exitCode)) {
      problems.push({
        key: `exited:${c.name}`,
        kind: "server.containerExited",
        severity: "critical",
        params: { name: c.name, code: c.exitCode },
        link,
      });
    }
    if ((recentRestarts.get(c.name) ?? 0) >= RESTART_LOOP_THRESHOLD) {
      problems.push({
        key: `restart-loop:${c.name}`,
        kind: "server.containerRestartLoop",
        severity: "critical",
        params: { name: c.name, count: recentRestarts.get(c.name) ?? 0 },
        link,
      });
    }
    if (c.state === "running" && c.health === "unhealthy") {
      problems.push({ key: `unhealthy:${c.name}`, kind: "server.containerUnhealthy", severity: "warning", params: { name: c.name }, link });
    }
  }
  for (const disk of disks) {
    if (disk.notMounted) {
      problems.push({ key: `disk-unmounted:${disk.label}`, kind: "server.diskNotMounted", severity: "critical", params: { label: disk.label }, link: "/server" });
      continue;
    }
    if (disk.total <= 0) continue;
    const pct = Math.round((disk.used / disk.total) * 100);
    if (pct >= DISK_WARNING_PCT) {
      problems.push({
        key: `disk:${disk.label}`,
        kind: "server.diskFull",
        severity: pct >= DISK_CRITICAL_PCT ? "critical" : "warning",
        params: { label: disk.label, pct },
        link: "/server",
      });
    }
  }
  return problems;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
