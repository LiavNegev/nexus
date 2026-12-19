import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/**
 * The newest Android app this server offers (ADR-025). `scripts/publish-apk.sh` fills a folder
 * with the signed APK and a latest.json; web and worker mount it read-only.
 */
export const DEFAULT_RELEASES_DIR = "/var/lib/nexus/mobile-releases";

export interface MobileRelease {
  versionCode: number;
  versionName: string;
  sha256: string;
  size: number;
  publishedAt: string;
  notes: string | null;
}

export const releasesDir = (env: NodeJS.ProcessEnv = process.env) => env.MOBILE_RELEASES_DIR || DEFAULT_RELEASES_DIR;

/** A plain file name only: no folders, no "..", so latest.json can never point outside the folder. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Turns the parsed latest.json into a release, or null when anything is off. */
export function parseLatest(raw: unknown): (MobileRelease & { file: string }) | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const { versionCode, versionName, sha256, size, publishedAt, notes, file } = r;
  if (typeof versionCode !== "number" || !Number.isInteger(versionCode) || versionCode < 1) return null;
  if (typeof versionName !== "string" || !versionName) return null;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) return null;
  if (typeof publishedAt !== "string" || Number.isNaN(Date.parse(publishedAt))) return null;
  if (typeof file !== "string" || !SAFE_NAME.test(file)) return null;
  return { versionCode, versionName, sha256, size, publishedAt, notes: typeof notes === "string" ? notes : null, file };
}

/** The published release, or null when none is published or the folder is inconsistent. */
export async function readLatestRelease(env: NodeJS.ProcessEnv = process.env): Promise<(MobileRelease & { file: string; path: string }) | null> {
  const dir = releasesDir(env);
  try {
    const latest = parseLatest(JSON.parse(await readFile(path.join(dir, "latest.json"), "utf8")));
    if (!latest) return null;
    const apkPath = path.join(dir, latest.file);
    const info = await stat(apkPath);
    // A size mismatch means a half-copied or swapped file: offer nothing rather than a broken update.
    if (!info.isFile() || info.size !== latest.size) return null;
    return { ...latest, path: apkPath };
  } catch {
    return null;
  }
}

/** What the API shows: the file name and server path stay private. */
export const publicRelease = ({ versionCode, versionName, sha256, size, publishedAt, notes }: MobileRelease): MobileRelease => ({ versionCode, versionName, sha256, size, publishedAt, notes });

export const apkStream = (apkPath: string) => Readable.toWeb(createReadStream(apkPath)) as ReadableStream<Uint8Array>;
