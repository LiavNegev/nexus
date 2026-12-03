import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { listContainers, type ContainerInfo } from "../docker";
import { HOST_STATE_KEY, type HostState } from "../server-metrics";
import { emptyBrief, RESOURCE_HIGH_PCT, type Brief } from "./types";

type Host = Pick<HostState, "sampledAt" | "cpuPct" | "memUsed" | "memTotal" | "uptimeS" | "disks">;
type Box = Pick<ContainerInfo, "state" | "health" | "exitCode">;

// 137 (SIGKILL) and 143 (SIGTERM) are what a deliberate `docker stop` leaves behind; 0 is a finished one-shot job (migrate).
const QUIET_EXIT_CODES = new Set([0, 137, 143]);

/** A container needs attention when it restarts in a loop, is unhealthy, or died with a real error. */
export function containerIsDown(c: Box): boolean {
  if (c.state === "restarting" || c.health === "unhealthy") return true;
  return (c.state === "exited" || c.state === "dead") && !QUIET_EXIT_CODES.has(c.exitCode);
}

/** Pure mapping from the worker's host sample and the Docker list to a brief. */
export function serverBriefFrom(host: Host | null, containers: Box[] | null): Brief {
  const memPct = host && host.memUsed !== null && host.memTotal ? (host.memUsed / host.memTotal) * 100 : null;
  // The fullest disk is the one that will cause trouble first.
  const diskPcts = (host?.disks ?? []).filter((d) => d.total > 0 && !d.notMounted).map((d) => (d.used / d.total) * 100);
  const diskPct = diskPcts.length ? Math.max(...diskPcts) : null;
  const cpuPct = host?.cpuPct ?? null;
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  const high = [cpuPct, memPct, diskPct].some((v) => v !== null && v > RESOURCE_HIGH_PCT);
  const down = containers?.some(containerIsDown) ?? false;

  let status: Brief["status"] = "ok";
  let reason: string | null = null;
  if (high) [status, reason] = ["warning", "resource_high"];
  else if (down) [status, reason] = ["warning", "container_down"];
  else if (containers === null || !host) [status, reason] = ["warning", "unavailable"];

  return emptyBrief("server", "/server", {
    status,
    reason,
    figures: [
      { key: "cpu", value: round(cpuPct), unit: "percent", max: 100 },
      { key: "ram", value: round(memPct), unit: "percent", max: 100 },
      { key: "disk", value: round(diskPct), unit: "percent", max: 100 },
      { key: "uptime", value: host?.uptimeS ?? null, unit: "duration_s" },
    ],
    updatedAt: host?.sampledAt ?? null,
    detail: {
      containers: containers && { running: containers.filter((c) => c.state === "running").length, stopped: containers.filter((c) => c.state !== "running").length },
    },
  });
}

export async function serverBrief(db: Database): Promise<Brief> {
  const [[row], containers] = await Promise.all([
    db.select().from(schema.systemState).where(eq(schema.systemState.key, HOST_STATE_KEY)).limit(1),
    // Docker unreachable is a state of its own (containers: null), not an error.
    listContainers().catch(() => null),
  ]);
  return serverBriefFrom((row?.value as unknown as HostState | undefined) ?? null, containers);
}
