import { randomBytes } from "node:crypto";
import { chown, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { APP_ID } from "@panel/core/apps/render";
import { config } from "./config";

// Files under the apps root. Every path is built from a checked app id and fixed
// names, and nothing here follows a symbolic link: a link planted inside an app's
// folder can neither redirect a write nor turn a delete into a delete elsewhere.

export function appDir(appId: string): string {
  if (!APP_ID.test(appId)) throw new Error(`invalid app id ${appId}`);
  return path.posix.join(config.appsRoot, appId);
}

/** The apps root must be a real folder (not a link) at exactly the configured path. */
export async function checkRoot(): Promise<void> {
  const real = await realpath(config.appsRoot);
  if (real !== config.appsRoot) throw new Error(`${config.appsRoot} resolves to ${real}; it must not be a link`);
  const stat = await lstat(config.appsRoot);
  if (!stat.isDirectory()) throw new Error(`${config.appsRoot} is not a folder`);
}

/** Refuses any existing link on the way from the apps root down to `target`. */
async function assertNoLinks(target: string): Promise<void> {
  const relative = path.posix.relative(config.appsRoot, target);
  if (relative.startsWith("..") || path.posix.isAbsolute(relative)) throw new Error(`${target} is outside the apps root`);
  let current = config.appsRoot;
  for (const part of relative.split("/").filter(Boolean)) {
    current = path.posix.join(current, part);
    const stat = await lstat(current).catch(() => null);
    if (!stat) return; // the rest does not exist yet
    if (stat.isSymbolicLink()) throw new Error(`${current} is a symbolic link`);
    if (!stat.isDirectory() && current !== target) throw new Error(`${current} is not a folder`);
  }
}

/** Creates a folder under the apps root (and its parents), optionally owned by "uid:gid". */
export async function ensureDir(target: string, owner?: string): Promise<void> {
  await assertNoLinks(target);
  await mkdir(target, { recursive: true, mode: 0o750 });
  await assertNoLinks(target);
  if (owner) {
    const match = /^(\d{1,5}):(\d{1,5})$/.exec(owner);
    if (!match) throw new Error(`invalid owner ${owner}`);
    await chown(target, Number(match[1]), Number(match[2]));
  }
}

/** Writes a file readable only by root, atomically, never through a link. */
export async function writePrivateFile(target: string, content: string): Promise<void> {
  await assertNoLinks(target);
  const existing = await lstat(target).catch(() => null);
  if (existing && !existing.isFile()) throw new Error(`${target} is not a regular file`);
  const temporary = `${target}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, content, { mode: 0o600, flag: "wx" });
  await rename(temporary, target);
}

export async function readJsonFile<T>(target: string): Promise<T | null> {
  await assertNoLinks(target);
  const stat = await lstat(target).catch(() => null);
  if (!stat) return null;
  if (!stat.isFile()) throw new Error(`${target} is not a regular file`);
  return JSON.parse(await readFile(target, "utf8")) as T;
}

/** Deletes an app's whole folder: data, compose file and secrets. Links inside are removed, not followed. */
export async function removeAppDir(appId: string): Promise<void> {
  const dir = appDir(appId);
  await assertNoLinks(dir);
  const stat = await lstat(dir).catch(() => null);
  if (!stat) return;
  if (!stat.isDirectory()) throw new Error(`${dir} is not a folder`);
  await rm(dir, { recursive: true, force: false });
}
