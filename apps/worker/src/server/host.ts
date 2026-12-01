import { readdir, readFile, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { parseCpuTimes, parseMemInfo, type CpuTimes, type DiskUsage, type MemInfo } from "@panel/core/server-metrics";

// The host's /proc and /sys are mounted read-only into the worker container.
const PROC = process.env.HOST_PROC ?? "/host/proc";
const SYS = process.env.HOST_SYS ?? "/host/sys";
// One entry per disk to report. Each is a bind mount of some path on that disk;
// the entry name is the label shown in the panel.
const DISKS = process.env.HOST_DISKS ?? "/host/disks";

const read = (file: string) => readFile(file, "utf8").catch(() => null);

export interface HostReading {
  cpu: CpuTimes | null;
  mem: MemInfo | null;
  load1: number | null;
  uptimeS: number | null;
  tempC: number | null;
  cpuCount: number;
  disks: DiskUsage[];
}

async function readTemperature(): Promise<number | null> {
  // Prefer the CPU package sensor; fall back to the hottest thermal zone.
  const hwmon = path.join(SYS, "class/hwmon");
  for (const entry of await readdir(hwmon).catch(() => [])) {
    if ((await read(path.join(hwmon, entry, "name")))?.trim() !== "coretemp") continue;
    const value = Number(await read(path.join(hwmon, entry, "temp1_input")));
    if (value > 0) return value / 1000;
  }
  const thermal = path.join(SYS, "class/thermal");
  const zones = (await readdir(thermal).catch(() => [])).filter((name) => name.startsWith("thermal_zone"));
  const temps = await Promise.all(zones.map(async (zone) => Number(await read(path.join(thermal, zone, "temp"))) / 1000));
  const valid = temps.filter((t) => t > 0 && t < 150);
  return valid.length ? Math.max(...valid) : null;
}

async function readDisks(): Promise<DiskUsage[]> {
  const labels = (await readdir(DISKS).catch(() => [])).sort();
  // The "root" entry is the system disk. Another entry on the same device means its disk
  // was not mounted when this container started, and the mount shows the folder under it.
  // So each entry must stand for its own physical disk (a folder on the system disk would
  // always look unmounted).
  const rootDevice = labels.includes("root") ? await stat(path.join(DISKS, "root")).then((s) => s.dev, () => null) : null;
  const disks = await Promise.all(
    labels.map(async (label) => {
      try {
        const fs = await statfs(path.join(DISKS, label));
        const total = fs.blocks * fs.bsize;
        const device = (await stat(path.join(DISKS, label))).dev;
        const notMounted = label !== "root" && rootDevice !== null && device === rootDevice;
        // Same as `df`: space reserved for root counts as used.
        return { label, total, used: total - fs.bavail * fs.bsize, ...(notMounted ? { notMounted: true } : {}) };
      } catch {
        return null;
      }
    }),
  );
  return disks.filter((disk) => disk !== null);
}

export async function readHost(): Promise<HostReading> {
  const [stat, meminfo, loadavg, uptime, tempC, disks] = await Promise.all([
    read(path.join(PROC, "stat")),
    read(path.join(PROC, "meminfo")),
    read(path.join(PROC, "loadavg")),
    read(path.join(PROC, "uptime")),
    readTemperature(),
    readDisks(),
  ]);
  const number = (text: string | null) => {
    const value = Number(text?.split(" ")[0]);
    return Number.isFinite(value) && text ? value : null;
  };
  return {
    cpu: stat ? parseCpuTimes(stat) : null,
    mem: meminfo ? parseMemInfo(meminfo) : null,
    load1: number(loadavg),
    uptimeS: number(uptime),
    tempC,
    cpuCount: stat ? stat.split("\n").filter((line) => /^cpu\d+ /.test(line)).length : 0,
    disks,
  };
}
