import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { must, run } from "./exec.ts";
import type { JobLog } from "./jobs.ts";
import { freeBytes, type BackupMount } from "./mounts.ts";
import { envMap } from "./parse.ts";
import { JobError } from "./types.ts";

// Backups of a container's data: <backupDir>/<container>/<time>/ with one tar per mount,
// dump.sql for Postgres, manifest.json (what belongs where) and VERIFIED, written last.

const MARK = ".made-by-nexus-host";
/** Left free on the disk whatever happens, so an update never fills the server. */
export const RESERVE_BYTES = 2 * 1024 ** 3;
const HOUR = 3_600_000;

export interface ManifestMount {
  source: string;
  destination: string;
  real: string;
  isDirectory: boolean;
  file: string;
  sha256: string;
}
export interface Manifest {
  container: string;
  image: string;
  imageId: string;
  composeFiles: string[];
  takenAt: string;
  mounts: ManifestMount[];
  notBackedUp: { source: string; destination: string; reason: string | null }[];
  dump: { file: string; sha256: string } | null;
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export function newBackupFolder(backupDir: string, container: string): string {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const parent = path.join(backupDir, container);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const folder = path.join(parent, new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15));
  mkdirSync(folder, { mode: 0o700 });
  writeFileSync(path.join(folder, MARK), "");
  return folder;
}

/** pg_dumpall inside the running container, streamed to a file. Checked for its closing line. */
export async function dumpPostgres(containerId: string, env: string[] | null, folder: string, log: JobLog): Promise<{ file: string; sha256: string }> {
  const vars = envMap(env);
  const user = vars.get("POSTGRES_USER") || vars.get("POSTGRESQL_USERNAME") || "postgres";
  const password = vars.get("POSTGRES_PASSWORD") || vars.get("POSTGRESQL_PASSWORD") || "";
  const file = path.join(folder, "dump.sql");
  const out = createWriteStream(file, { mode: 0o600 });
  let written = 0;
  let checkAt = 0;
  // The password goes through the environment, so it is in no process list and no log.
  const result = await run("docker", ["exec", "--env", "PGPASSWORD", containerId, "pg_dumpall", `--username=${user}`, "--clean", "--if-exists"], {
    env: { PGPASSWORD: password },
    timeoutMs: 2 * HOUR,
    async onStdout(chunk) {
      written += chunk.length;
      if (written >= checkAt) {
        checkAt = written + 64 * 1024 * 1024;
        if (freeBytes(folder) < RESERVE_BYTES / 2) throw new JobError("no_space", "The disk is almost full; the database dump was stopped.");
      }
      if (!out.write(chunk)) await once(out, "drain");
    },
  });
  await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
  if (result.code !== 0) throw new JobError("backup_failed", `pg_dumpall failed (exit code ${result.code}).`);
  const handle = await open(file, "r");
  const tail = Buffer.alloc(Math.min(written, 512));
  await handle.read(tail, 0, tail.length, written - tail.length);
  await handle.close();
  if (!tail.toString("utf8").includes("PostgreSQL database cluster dump complete")) throw new JobError("backup_failed", "The database dump is not complete.");
  log.line(`Database dump: ${size(written)}, complete.`);
  return { file: "dump.sql", sha256: await sha256(file) };
}

const TAR_META = ["--numeric-owner", "--acls", "--xattrs", "--xattrs-include=*"];
/** A single file is packed from its folder; a directory is packed as "." from inside. */
const tarSource = (m: Pick<BackupMount, "real" | "isDirectory">) => (m.isDirectory ? ["--directory", m.real, "--", "."] : ["--directory", path.dirname(m.real), "--", `./${path.basename(m.real)}`]);

/** Packs every mount and proves each archive equals the folder. The container must be stopped. */
export async function backupMounts(mounts: readonly BackupMount[], folder: string, log: JobLog): Promise<ManifestMount[]> {
  const done: ManifestMount[] = [];
  for (const [index, mount] of mounts.filter((m) => m.backedUp).entries()) {
    const file = `mount-${index}.tar`;
    const full = path.join(folder, file);
    await must("tar", ["--create", "--file", full, "--one-file-system", "--sparse", ...TAR_META, ...tarSource(mount)], { timeoutMs: HOUR });
    // --compare reads both sides again: content, owner, mode and time of every entry.
    const compare = await run("tar", ["--compare", "--file", full, ...TAR_META, "--directory", mount.isDirectory ? mount.real : path.dirname(mount.real)], { timeoutMs: HOUR });
    if (compare.code !== 0) throw new JobError("backup_failed", `The backup of ${mount.destination} does not match the original.`);
    done.push({ source: mount.source, destination: mount.destination, real: mount.real, isDirectory: mount.isDirectory, file, sha256: await sha256(full) });
    log.line(`Backed up ${mount.destination} (${size(mount.bytes ?? 0)}), compared with the original: identical.`);
  }
  return done;
}

export function writeManifest(folder: string, manifest: Manifest): void {
  writeFileSync(path.join(folder, "manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  writeFileSync(path.join(folder, "SHA256SUMS"), [...manifest.mounts, ...(manifest.dump ? [manifest.dump] : [])].map((m) => `${m.sha256}  ${m.file}\n`).join(""), { mode: 0o600 });
  writeFileSync(path.join(folder, "VERIFIED"), `${new Date().toISOString()}\n`, { mode: 0o600 });
}

/** Puts the data back. Nothing is deleted before every archive has passed its checksum again. */
export async function restoreMounts(folder: string, log: JobLog): Promise<void> {
  if (!existsSync(path.join(folder, "VERIFIED"))) throw new Error("the backup was never verified");
  const manifest = JSON.parse(readFileSync(path.join(folder, "manifest.json"), "utf8")) as Manifest;
  for (const mount of manifest.mounts) if ((await sha256(path.join(folder, mount.file))) !== mount.sha256) throw new Error(`${mount.file} is damaged`);
  for (const mount of manifest.mounts) {
    if (mount.isDirectory) await must("find", [mount.real, "-xdev", "-mindepth", "1", "-delete"], { timeoutMs: HOUR });
    const target = mount.isDirectory ? mount.real : path.dirname(mount.real);
    await must("tar", ["--extract", "--file", path.join(folder, mount.file), "--preserve-permissions", "--same-owner", "--sparse", ...TAR_META, "--directory", target], { timeoutMs: HOUR });
    log.line(`Restored ${mount.destination}.`);
  }
}

/** Keeps the newest `keep` verified backups of one container. Only folders this service made are touched. */
export function rotateBackups(backupDir: string, container: string, keep: number): string[] {
  const parent = path.join(backupDir, container);
  if (!existsSync(parent)) return [];
  const ours = readdirSync(parent).filter((n) => existsSync(path.join(parent, n, MARK))).sort().reverse();
  const verified = ours.filter((n) => existsSync(path.join(parent, n, "VERIFIED")));
  const kept = new Set(verified.slice(0, keep));
  // An unverified folder is a cut-off attempt; it goes once a newer verified one exists.
  const old = ours.filter((n) => !kept.has(n) && verified[0] !== undefined && n < verified[0]);
  for (const name of old) rmSync(path.join(parent, name), { recursive: true, force: true });
  return old;
}

export const size = (bytes: number) => (bytes < 1024 ** 2 ? `${Math.ceil(bytes / 1024)} KiB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${(bytes / 1024 ** 3).toFixed(1)} GiB`);
