import { getContainerStats, listContainers, type ContainerInfo, type RawContainerStats } from "@panel/core/docker";
import { createNotification } from "@panel/core/notifications";
import {
  containerRates,
  cpuPercent,
  detectProblems,
  HOST_STATE_KEY,
  type CpuTimes,
  type HostState,
} from "@panel/core/server-metrics";
import { schema, type Database } from "@panel/db";
import { eq } from "drizzle-orm";
import { readHost } from "./host";

export const SAMPLE_INTERVAL_S = 30;
const PROBLEMS_STATE_KEY = "server.problems";
const RESTART_WINDOW_MS = 10 * 60 * 1000;

async function setState(db: Database, key: string, value: Record<string, unknown>) {
  await db
    .insert(schema.systemState)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.systemState.key, set: { value, updatedAt: new Date() } });
}

export function startServerMonitor(db: Database): () => void {
  let previousCpu: CpuTimes | null = null;
  let previousAt = 0;
  const previousStats = new Map<string, RawContainerStats>();
  // Restart counter readings per container, to spot restart loops.
  const restartHistory = new Map<string, { at: number; count: number }[]>();
  let running = false;
  let dockerWasOk = true;

  const sample = async () => {
    if (running) return; // a slow run must not overlap the next one
    running = true;
    try {
      const now = Date.now();
      const ts = new Date(now);
      const seconds = previousAt ? (now - previousAt) / 1000 : 0;

      const host = await readHost();
      const cpuPct = previousCpu && host.cpu ? cpuPercent(previousCpu, host.cpu) : null;
      previousCpu = host.cpu;

      let containers: ContainerInfo[] = [];
      let dockerOk = true;
      try {
        containers = await listContainers();
      } catch (error) {
        dockerOk = false;
        if (dockerWasOk) console.error("[server-monitor] Docker API unavailable:", error);
      }
      dockerWasOk = dockerOk;

      const rows: (typeof schema.containerSamples.$inferInsert)[] = [];
      await Promise.all(
        containers
          .filter((c) => c.state === "running")
          .map(async (c) => {
            try {
              const stats = await getContainerStats(c.id);
              const rates = containerRates(previousStats.get(c.name), stats, seconds);
              previousStats.set(c.name, stats);
              rows.push({ ts, name: c.name, ...rates, memUsed: stats.memUsed, memLimit: stats.memLimit });
            } catch {
              previousStats.delete(c.name);
            }
          }),
      );
      previousAt = now;

      await db.insert(schema.hostSamples).values({
        ts,
        cpuPct,
        memUsed: host.mem?.used,
        memTotal: host.mem?.total,
        load1: host.load1,
        tempC: host.tempC,
      });
      if (rows.length) await db.insert(schema.containerSamples).values(rows);

      const state: HostState = {
        sampledAt: ts.toISOString(),
        cpuPct,
        cpuCount: host.cpuCount,
        memUsed: host.mem?.used ?? null,
        memTotal: host.mem?.total ?? null,
        load1: host.load1,
        tempC: host.tempC,
        uptimeS: host.uptimeS,
        disks: host.disks,
        dockerOk,
      };
      await setState(db, HOST_STATE_KEY, { ...state });

      if (dockerOk) await reportProblems(db, containers, host.disks, restartHistory, now);
    } catch (error) {
      console.error("[server-monitor] sample failed:", error);
    } finally {
      running = false;
    }
  };

  void sample();
  const timer = setInterval(() => void sample(), SAMPLE_INTERVAL_S * 1000);
  return () => clearInterval(timer);
}

async function reportProblems(
  db: Database,
  containers: ContainerInfo[],
  disks: HostState["disks"],
  restartHistory: Map<string, { at: number; count: number }[]>,
  now: number,
) {
  const recentRestarts = new Map<string, number>();
  for (const c of containers) {
    const history = (restartHistory.get(c.name) ?? []).filter((entry) => now - entry.at <= RESTART_WINDOW_MS);
    history.push({ at: now, count: c.restartCount });
    restartHistory.set(c.name, history);
    // A drop means the container was re-created and its counter started over.
    recentRestarts.set(c.name, Math.max(0, c.restartCount - (history[0]?.count ?? c.restartCount)));
  }

  const problems = detectProblems(containers, disks, recentRestarts);

  // Notify only about problems that were not already active on the previous run,
  // so a container that stays down does not alert again after being acknowledged.
  const [stored] = await db.select().from(schema.systemState).where(eq(schema.systemState.key, PROBLEMS_STATE_KEY)).limit(1);
  const known = new Set((stored?.value as { keys?: string[] } | undefined)?.keys ?? []);
  const fresh = problems.filter((problem) => !known.has(problem.key));

  if (fresh.length) {
    const users = await db.select({ id: schema.user.id }).from(schema.user);
    for (const problem of fresh) {
      for (const user of users) {
        await createNotification(db, {
          userId: user.id,
          module: "server",
          kind: problem.kind,
          severity: problem.severity,
          params: problem.params,
          link: problem.link,
          dedupeKey: `server:${problem.key}`,
        });
      }
      console.log(`[server-monitor] problem: ${problem.key}`);
    }
  }
  await setState(db, PROBLEMS_STATE_KEY, { keys: problems.map((problem) => problem.key) });
}
