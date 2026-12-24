import type { DebianPackage, DebianUpdates } from "./types.ts";

// Pure functions: reading image names, versions and apt's output. All unit-tested.

export const CONTAINER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,199}$/;

export interface ImageRef {
  registry: string;
  repository: string;
  tag: string;
}

/**
 * Splits an image reference as Docker does (same rules as packages/core/src/image-updates.ts).
 * null: pinned to a digest, or not something a registry serves.
 */
export function parseImageRef(image: string): ImageRef | null {
  if (!image || image.startsWith("-") || image.includes("@") || image.startsWith("sha256:")) return null;
  const parts = image.split("/");
  const first = parts[0]!;
  const hasRegistry = parts.length > 1 && (first.includes(".") || first.includes(":") || first === "localhost");
  let registry = hasRegistry ? first : "docker.io";
  let name = (hasRegistry ? parts.slice(1) : parts).join("/");
  const colon = name.lastIndexOf(":");
  const tag = colon === -1 ? "latest" : name.slice(colon + 1);
  if (colon !== -1) name = name.slice(0, colon);
  if (registry === "docker.io" || registry === "index.docker.io") {
    registry = "registry-1.docker.io";
    if (!name.includes("/")) name = `library/${name}`;
  }
  if (!/^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*$/.test(name)) return null;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag)) return null;
  if (!/^[a-zA-Z0-9.-]+(?::\d+)?$/.test(registry)) return null;
  return { registry, repository: name, tag };
}

export type Labels = Record<string, string> | null | undefined;

/** The version a person recognises: the image's own label, else the start of its digest. */
export function imageVersion(labels: Labels, digest: string | null): string | null {
  const label = labels?.["org.opencontainers.image.version"]?.trim();
  if (label) return label.slice(0, 80);
  return digest ? digest.replace(/^.*sha256:/, "").slice(0, 12) : null;
}

export const envMap = (env: readonly string[] | null | undefined) =>
  new Map((env ?? []).map((entry) => { const eq = entry.indexOf("="); return [entry.slice(0, eq), entry.slice(eq + 1)] as const; }));

export interface ImageFacts {
  ref: string;
  env: readonly string[] | null | undefined;
  labels: Labels;
}
export interface DatabaseInfo {
  engine: string;
  /** The part of the version that decides whether old data files can be read; null = cannot tell. */
  major: string | null;
}

/**
 * `parts`: how many numbers make a "major" (data format) version. MariaDB, MySQL and MongoDB change
 * their data files between 11.4 and 11.8, 8.0 and 8.4, 7.0 and 8.0; Postgres and the rest between 16 and 17.
 */
const ENGINES: { engine: string; names: string[]; env: string[]; parts: 1 | 2 }[] = [
  { engine: "postgres", names: ["postgres", "postgresql", "postgis", "pgvector", "timescaledb", "supabase"], env: ["PG_MAJOR"], parts: 1 },
  { engine: "mariadb", names: ["mariadb"], env: ["MARIADB_VERSION"], parts: 2 },
  { engine: "mysql", names: ["mysql", "percona"], env: ["MYSQL_MAJOR", "MYSQL_VERSION"], parts: 2 },
  { engine: "mongo", names: ["mongo", "mongodb"], env: ["MONGO_MAJOR", "MONGO_VERSION"], parts: 2 },
  { engine: "valkey", names: ["valkey"], env: ["VALKEY_VERSION"], parts: 1 },
  { engine: "redis", names: ["redis", "keydb", "dragonfly"], env: ["REDIS_VERSION"], parts: 1 },
  { engine: "influxdb", names: ["influxdb"], env: ["INFLUXDB_VERSION"], parts: 1 },
  { engine: "elasticsearch", names: ["elasticsearch", "opensearch"], env: ["ELASTIC_VERSION"], parts: 1 },
  { engine: "clickhouse", names: ["clickhouse"], env: ["CLICKHOUSE_VERSION"], parts: 1 },
  { engine: "cassandra", names: ["cassandra"], env: ["CASSANDRA_VERSION"], parts: 1 },
  { engine: "neo4j", names: ["neo4j"], env: ["NEO4J_VERSION"], parts: 1 },
];
/** Tools that talk to a database and carry its name, but hold no data files. */
const NOT_A_DATABASE = /(^|[-_.])(exporter|express|admin|commander|insight|backup|web|ui|proxy|operator|client|cli)([-_.]|$)/;

/** Leading version number with `parts` parts: "8.4.3-debian" -> "8.4", "17-alpine" -> "17". */
function majorOf(version: string | undefined, parts: 1 | 2): string | null {
  const match = /^(?:\d+:)?v?(\d+)(?:\.(\d+))?/.exec(version?.trim() ?? "");
  if (!match) return null;
  if (parts === 1) return match[1]!;
  return match[2] === undefined ? null : `${match[1]}.${match[2]}`;
}

/** Is this image a database, and which major version? null: not a database we know. */
export function databaseInfo(image: ImageFacts): DatabaseInfo | null {
  const env = envMap(image.env);
  const withoutDigest = image.ref.split("@")[0]!;
  const lastPart = withoutDigest.split("/").pop()!;
  const [name = "", tag] = lastPart.split(":");
  const words = NOT_A_DATABASE.test(name) ? [] : name.toLowerCase().split(/[-_.]/);
  // PG_MAJOR marks every image built on the official Postgres one, whatever it is called.
  const found = env.has("PG_MAJOR") ? ENGINES[0]! : ENGINES.find((e) => e.names.some((n) => words.includes(n)));
  if (!found) return null;
  for (const key of found.env) {
    const major = majorOf(env.get(key), found.parts);
    if (major) return { engine: found.engine, major };
  }
  return { engine: found.engine, major: majorOf(image.labels?.["org.opencontainers.image.version"], found.parts) ?? majorOf(tag, found.parts) };
}

/** May the old image's data be opened by the new one? Anything that cannot be determined is a no. */
export function sameDatabaseMajor(before: ImageFacts, after: ImageFacts): boolean {
  const a = databaseInfo(before);
  const b = databaseInfo(after);
  if (!a && !b) return true;
  return a !== null && b !== null && a.engine === b.engine && a.major !== null && a.major === b.major;
}

// ---------------------------------------------------------------- apt

const DOCKER_PACKAGES = new Set(["docker.io", "docker-ce", "containerd", "containerd.io", "runc"]);
export const restartsDocker = (names: Iterable<string>) => [...names].some((name) => DOCKER_PACKAGES.has(name));

/**
 * Reads `apt-get -s upgrade` (LC_ALL=C). Lines look like
 *   Inst docker.io [26.1.5-1] (26.1.5-2 Debian:13.8/stable [amd64])
 *   Inst linux-image-6.12.118 (6.12.118-1 Debian-Security:13/stable-security [amd64])
 *   Remv something [1.0]
 */
export function parseAptSimulation(output: string, debianMajor: string | null): Pick<DebianUpdates, "packages" | "restartsDocker" | "blocked"> {
  const packages: DebianPackage[] = [];
  let removes = false;
  let releaseChange = false;
  for (const line of output.split("\n")) {
    if (/^Remv\s/.test(line)) removes = true;
    const match = /^Inst (\S+) (?:\[([^\]]+)\] )?\((\S+)\s*(.*?)\s*(?:\[[^\]]*\])?\)/.exec(line);
    if (!match) continue;
    const origins = match[4]!;
    packages.push({ name: match[1]!, currentVersion: match[2] ?? null, newVersion: match[3]!, security: /Debian-Security:/.test(origins) });
    for (const origin of origins.matchAll(/Debian[A-Za-z -]*:(\d+)/g)) if (debianMajor !== null && origin[1] !== debianMajor) releaseChange = true;
  }
  return { packages, restartsDocker: restartsDocker(packages.map((p) => p.name)), blocked: removes ? "would_remove" : releaseChange ? "release_change" : null };
}

/** `apt-cache policy a b` -> versions per package. */
export function parseAptPolicy(output: string): Map<string, { installed: string | null; candidate: string | null }> {
  const result = new Map<string, { installed: string | null; candidate: string | null }>();
  let current: { installed: string | null; candidate: string | null } | null = null;
  for (const line of output.split("\n")) {
    const header = /^(\S+):$/.exec(line);
    if (header) result.set(header[1]!, (current = { installed: null, candidate: null }));
    const value = /^ {2}(Installed|Candidate): (\S+)$/.exec(line);
    if (value && current) current[value[1] === "Installed" ? "installed" : "candidate"] = value[2] === "(none)" ? null : value[2]!;
  }
  return result;
}

/**
 * Is a newer kernel installed than the one running? Debian only writes /run/reboot-required when an
 * optional package is there, so the kernel is checked here as well.
 */
export function newerKernelInstalled(bootFiles: readonly string[], running: string): boolean {
  const numbers = (version: string) => version.match(/\d+/g)?.map(Number) ?? [];
  // "6.12.94+deb13-amd64" -> flavour "amd64", so a "-cloud-amd64" kernel is not compared with it.
  const flavour = (version: string) => version.replace(/^[\d.]+[^-]*-?(?:\d+-)?/, "");
  const now = numbers(running.replace(/-[a-z].*$/, ""));
  return bootFiles
    .filter((file) => file.startsWith("vmlinuz-"))
    .map((file) => file.slice("vmlinuz-".length))
    .filter((version) => flavour(version) === flavour(running))
    .some((version) => {
      const other = numbers(version.replace(/-[a-z].*$/, ""));
      for (let i = 0; i < Math.max(now.length, other.length); i++) {
        const difference = (other[i] ?? 0) - (now[i] ?? 0);
        if (difference !== 0) return difference > 0;
      }
      return false;
    });
}
