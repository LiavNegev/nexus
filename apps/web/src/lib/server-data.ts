import "server-only";
import { stackIconFor, type AppIcon } from "@panel/core/app-icons";
import { listContainers, type ContainerInfo } from "@panel/core/docker";
import { containersWithUpdates } from "@panel/core/image-updates-store";
import { HOST_STATE_KEY, type HostState } from "@panel/core/server-metrics";
import { getDb, schema } from "@panel/db";
import { eq, sql } from "drizzle-orm";

export interface ContainerView extends ContainerInfo {
  cpuPct: number | null;
  memUsed: number | null;
  memLimit: number | null;
  netRx: number | null;
  netTx: number | null;
  /** The registry has a newer image for this container's tag. */
  updateAvailable: boolean;
}

export interface ServerOverview {
  /** Latest host reading published by the worker; null before its first sample. */
  host: HostState | null;
  containers: ContainerView[];
  /** Logo per stack (project name), for clients that do not share the web's icon rules (the Android app). */
  stackIcons: Record<string, AppIcon>;
  /** False when the Docker API could not be reached. */
  dockerOk: boolean;
  generatedAt: string;
}

type LatestSample = {
  name: string;
  cpu_pct: number | null;
  mem_used: string | null;
  mem_limit: string | null;
  net_rx: number | null;
  net_tx: number | null;
};

const toNumber = (value: string | number | null | undefined) => (value === null || value === undefined ? null : Number(value));

export async function getServerOverview(): Promise<ServerOverview> {
  const db = getDb();
  const [hostRows, latest, containers] = await Promise.all([
    db.select().from(schema.systemState).where(eq(schema.systemState.key, HOST_STATE_KEY)).limit(1),
    db.execute<LatestSample>(sql`
      select distinct on (name) name, cpu_pct, mem_used, mem_limit, net_rx, net_tx
      from container_samples
      where ts > now() - interval '2 minutes' and interval_s = 30
      order by name, ts desc`),
    listContainers().catch(() => null),
  ]);

  const samples = new Map(latest.rows.map((row) => [row.name, row]));
  const updates = containers ? await containersWithUpdates(db, containers).catch(() => new Set<string>()) : new Set<string>();
  return {
    host: (hostRows[0]?.value as unknown as HostState | undefined) ?? null,
    dockerOk: containers !== null,
    generatedAt: new Date().toISOString(),
    containers: (containers ?? []).map((c) => {
      const s = c.state === "running" ? samples.get(c.name) : undefined;
      return {
        ...c,
        cpuPct: s?.cpu_pct ?? null,
        memUsed: toNumber(s?.mem_used),
        memLimit: toNumber(s?.mem_limit),
        netRx: s?.net_rx ?? null,
        netTx: s?.net_tx ?? null,
        updateAvailable: updates.has(c.name),
      };
    }),
    stackIcons: stackIcons(containers ?? []),
  };
}

function stackIcons(containers: ContainerInfo[]): Record<string, AppIcon> {
  const projects = [...new Set(containers.map((c) => c.project))].filter((project) => project !== null);
  return Object.fromEntries(
    projects.flatMap((project) => {
      const icon = stackIconFor(project, containers.filter((c) => c.project === project));
      return icon ? [[project, icon]] : [];
    }),
  );
}

export const HISTORY_RANGES = {
  "1h": { span: "1 hour", bucket: "30 seconds" },
  "24h": { span: "24 hours", bucket: "5 minutes" },
  "7d": { span: "7 days", bucket: "30 minutes" },
} as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;

export interface HistoryPoint {
  /** Epoch milliseconds. */
  t: number;
  cpu: number | null;
  mem: number | null;
  temp?: number | null;
}

type HistoryRow = {
  t: Date;
  cpu: number | null;
  mem: string | null;
  temp?: number | null;
};

/** Averages per time bucket for the host, or for one container when `container` is given. */
export async function getHistory(range: HistoryRange, container?: string): Promise<HistoryPoint[]> {
  const { span, bucket } = HISTORY_RANGES[range];
  const t = sql`date_bin(interval '${sql.raw(bucket)}', ts, timestamptz '2000-01-01')`;
  const since = sql`ts > now() - interval '${sql.raw(span)}'`;
  const result = container
    ? await getDb().execute<HistoryRow>(sql`
        select ${t} as t, avg(cpu_pct) as cpu, avg(mem_used) as mem
        from container_samples where name = ${container} and ${since} group by 1 order by 1`)
    : await getDb().execute<HistoryRow>(sql`
        select ${t} as t, avg(cpu_pct) as cpu, avg(mem_used) as mem, avg(temp_c) as temp
        from host_samples where ${since} group by 1 order by 1`);
  return result.rows.map((row) => ({
    t: new Date(row.t).getTime(),
    cpu: row.cpu,
    mem: toNumber(row.mem),
    ...(container ? {} : { temp: row.temp ?? null }),
  }));
}

export interface BreakdownItem {
  name: string;
  /** Share of the whole machine (all cores), like the host's CPU figure. */
  cpuPct: number | null;
  memUsed: number | null;
}

export interface Breakdown {
  /** Start of the time bucket, epoch milliseconds. */
  from: number;
  to: number;
  host: { cpuPct: number | null; memUsed: number | null };
  containers: BreakdownItem[];
  /** Host total minus every container: the system, aaPanel, Tailscale and anything else outside Docker. */
  outside: { cpuPct: number | null; memUsed: number | null };
}

type BreakdownRow = { name: string; cpu: number | null; mem: string | null };

/**
 * Who used the CPU and memory in the chart bucket that starts at `from`: each container's
 * average over that bucket, from the same 30-second samples the charts are drawn from.
 */
export async function getBreakdown(range: HistoryRange, from: number): Promise<Breakdown> {
  const { bucket } = HISTORY_RANGES[range];
  const db = getDb();
  const start = new Date(from);
  const window = sql`ts >= ${start} and ts < ${start}::timestamptz + interval '${sql.raw(bucket)}'`;
  const [hostRows, rows, state] = await Promise.all([
    // Weighted by each row's length (30-second samples and 5-minute rollups can share a bucket).
    db.execute<{ cpu: number | null; mem: string | null }>(sql`
      select sum(cpu_pct * interval_s) / nullif(sum(interval_s) filter (where cpu_pct is not null), 0) as cpu,
             sum(mem_used * interval_s) / nullif(sum(interval_s) filter (where mem_used is not null), 0) as mem
      from host_samples where ${window}`),
    // Divided by the time the host was sampled, not by the container's own samples: a
    // container that ran for three minutes of the bucket counts for those three minutes.
    db.execute<BreakdownRow>(sql`
      with h as (select nullif(sum(interval_s), 0) as span from host_samples where ${window})
      select name, sum(cpu_pct * interval_s) / h.span as cpu, sum(mem_used * interval_s) / h.span as mem
      from container_samples, h where ${window} group by name, h.span`),
    db.select().from(schema.systemState).where(eq(schema.systemState.key, HOST_STATE_KEY)).limit(1),
  ]);
  // Container CPU is a share of one core (it can pass 100%); the host's is of the whole machine.
  const cores = Math.max(1, (state[0]?.value as unknown as HostState | undefined)?.cpuCount ?? 1);
  const containers = rows.rows
    .map((row) => ({ name: row.name, cpuPct: row.cpu === null ? null : Number(row.cpu) / cores, memUsed: toNumber(row.mem) }))
    .sort((a, b) => (b.cpuPct ?? 0) - (a.cpuPct ?? 0));
  const hostCpu = hostRows.rows[0]?.cpu;
  const host = { cpuPct: hostCpu === null || hostCpu === undefined ? null : Number(hostCpu), memUsed: toNumber(hostRows.rows[0]?.mem) };
  const sumCpu = containers.reduce((sum, c) => sum + (c.cpuPct ?? 0), 0);
  const sumMem = containers.reduce((sum, c) => sum + (c.memUsed ?? 0), 0);
  return {
    from,
    to: from + bucketMs(bucket),
    host,
    containers,
    // Containers can add up to more than the host (their memory counts active page cache,
    // the host's "used" does not): then the rest is unknown, not zero.
    outside: {
      cpuPct: host.cpuPct === null || sumCpu > host.cpuPct * 1.05 ? null : Math.max(0, host.cpuPct - sumCpu),
      memUsed: host.memUsed === null || sumMem > host.memUsed * 1.05 ? null : Math.max(0, host.memUsed - sumMem),
    },
  };
}

function bucketMs(bucket: string): number {
  const [amount, unit] = bucket.split(" ");
  return Number(amount) * (unit!.startsWith("second") ? 1000 : 60_000);
}
