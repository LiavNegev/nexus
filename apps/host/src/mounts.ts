import { lstatSync, realpathSync, statfsSync, type Dirent } from "node:fs";
import { lstat, opendir } from "node:fs/promises";
import path from "node:path";
import { isUp, nameOf, type Container } from "./docker.ts";
import type { MountReason, PlanMount } from "./types.ts";

// Which of a container's folders are backed up before an update, and how large they are.

/** Parts of the machine itself; nothing of the container's own lives there. */
const SYSTEM = /^(\/proc|\/sys|\/dev|\/run|\/var\/run|\/tmp\/\.X11-unix)(\/|$)|\.sock$|^\/etc\/(localtime|timezone|hostname|hosts|resolv\.conf|machine-id|passwd|group|ssl\/certs|ca-certificates)(\/|$)/;
/** Folders so general that emptying and restoring them could break the server. */
const TOO_GENERAL = new Set(["/", "/etc", "/usr", "/bin", "/sbin", "/lib", "/lib64", "/boot", "/var", "/var/lib", "/var/lib/docker", "/var/lib/docker/volumes", "/var/log", "/home", "/root", "/opt", "/srv", "/mnt", "/media", "/tmp"]);

/** The same for whole home folders: somebody works in them while a rollback would empty them. */
const tooGeneral = (folder: string) => TOO_GENERAL.has(folder) || /^\/home\/[^/]+$/.test(folder);

const inside = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith("/") ? parent : `${parent}/`);
const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);

/** Why a mount is left out, decided without reading the disk. null = back it up if it is small enough. */
export function mountReason(mount: Container["Mounts"][number], own: Container, all: readonly Container[]): MountReason | null {
  if (mount.Type === "tmpfs" || !mount.Source || SYSTEM.test(mount.Source)) return "system";
  if (!mount.RW) return "read_only";
  if (tooGeneral(mount.Source)) return "shared";
  // Restoring a folder another container also writes to would throw away that container's work.
  return writtenByOthers(mount.Source, own, all) ? "shared" : null;
}

const writtenByOthers = (folder: string, own: Container, all: readonly Container[], resolve = (source: string) => source) =>
  all.some((other) => other.Id !== own.Id && other.Mounts.some((m) => m.RW && m.Source && !SYSTEM.test(m.Source) && overlaps(resolve(m.Source), folder)));

/** Docker keeps a path as it was typed, so two containers can name one folder differently (a symlink). */
function realOrSame(source: string): string {
  try {
    return realpathSync(source);
  } catch {
    return source;
  }
}

/**
 * Bytes on disk below a path; null when it is over the limit, takes too long to count, or has another
 * disk mounted inside: tar would leave that out, and a restore could not empty the folder around it.
 * Stops at the limit, so a media library of terabytes costs no more than a small folder.
 */
export async function measure(root: string, limit: number, deadline = Date.now() + 10_000): Promise<number | null> {
  let total = 0;
  let seen = 0;
  const device = (await lstat(root)).dev;
  const walk = async (current: string): Promise<boolean> => {
    const info = await lstat(current).catch(() => null);
    if (!info) return true;
    if (info.dev !== device) return false;
    total += info.blocks * 512;
    if (total > limit || (++seen % 256 === 0 && Date.now() > deadline)) return false;
    if (!info.isDirectory()) return true;
    const entries: Dirent[] = [];
    for await (const entry of await opendir(current)) entries.push(entry);
    for (const entry of entries) if (!(await walk(path.join(current, entry.name)))) return false;
    return true;
  };
  return (await walk(root)) ? total : null;
}

export interface BackupMount extends PlanMount {
  /** Real path, links resolved: what tar reads and a restore empties. */
  real: string;
  isDirectory: boolean;
}

export async function planMounts(own: Container, all: readonly Container[], limit: number): Promise<BackupMount[]> {
  const result: BackupMount[] = [];
  for (const mount of own.Mounts) {
    const entry: BackupMount = { source: mount.Source || mount.Name || mount.Type, destination: mount.Destination, bytes: null, backedUp: false, reason: mountReason(mount, own, all), real: mount.Source, isDirectory: true };
    if (entry.reason === null) {
      try {
        entry.real = realpathSync(mount.Source);
        const info = lstatSync(entry.real);
        entry.isDirectory = info.isDirectory();
        if (tooGeneral(entry.real) || writtenByOthers(entry.real, own, all, realOrSame)) entry.reason = "shared";
        else if (!info.isDirectory() && !info.isFile()) entry.reason = "system";
        else {
          entry.bytes = await measure(entry.real, limit);
          entry.reason = entry.bytes === null ? "too_large" : null;
        }
      } catch {
        // Unreadable (a network volume, no permission): treated as not backed up, so it must be accepted.
        entry.bytes = null;
        entry.reason = "too_large";
      }
      entry.backedUp = entry.reason === null;
    }
    result.push(entry);
  }
  return result;
}

/** Free bytes on the disk that holds a path (or its nearest existing parent). */
export function freeBytes(target: string): number {
  for (let current = target; ; current = path.dirname(current)) {
    try {
      const stats = statfsSync(current);
      return stats.bavail * stats.bsize;
    } catch (error) {
      if (current === "/") throw error;
    }
  }
}

/** Containers that use this one's network ("network_mode: service:x"); they lose it when it is replaced. */
export const dependentsOf = (own: Container, all: readonly Container[]) =>
  all.filter((c) => c.Id !== own.Id && [`container:${own.Id}`, `container:${nameOf(own)}`].includes(c.HostConfig.NetworkMode) && isUp(c));
