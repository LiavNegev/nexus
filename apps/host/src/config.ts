import { readFileSync } from "node:fs";
import path from "node:path";

export const VERSION = "1.0.0";

export interface Config {
  socketPath: string;
  /** Group that may use the socket: the group the web container runs as. null = leave it (tests). */
  socketGid: number | null;
  stateDir: string;
  backupDir: string;
  /** A mount larger than this is not backed up; the person must accept that first. */
  backupLimitBytes: number;
  keepBackups: number;
  /** The live git checkout of Nexus and the account that owns it; null = no "nexus" component. */
  liveDir: string | null;
  liveOwner: string | null;
  /** Compose project of the panel itself: never updated as a plain container. */
  panelProject: string;
  /** Test installs: apt, power and component jobs only pretend. */
  dryRunHost: boolean;
  /** Test installs: only containers whose name starts with this exist for the service. */
  onlyContainers: string | null;
  healthTimeoutSec: number;
  healthMaxSec: number;
  /** Without a health check: how long the container must keep running. */
  stableSec: number;
  checkIntervalHours: number;
  /** Registries spoken to over plain http. Loopback only, test installs only. */
  insecureRegistries: string[];
  /** auto: systemd units when root under systemd, else a detached process. */
  jobRunner: "auto" | "systemd" | "process";
}

export const DEFAULTS: Config = {
  socketPath: "/run/nexus-host/nexus-host.sock",
  socketGid: 1000,
  stateDir: "/var/lib/nexus-host",
  backupDir: "/var/backups/nexus-host",
  backupLimitBytes: 2 * 1024 ** 3,
  keepBackups: 3,
  liveDir: null,
  liveOwner: null,
  panelProject: "nexus",
  dryRunHost: false,
  onlyContainers: null,
  healthTimeoutSec: 180,
  healthMaxSec: 600,
  stableSec: 30,
  checkIntervalHours: 24,
  insecureRegistries: [],
  jobRunner: "auto",
};

export const configPath = () => process.env.NEXUS_HOST_CONFIG ?? "/etc/nexus-host/config.json";

/** Fills in the defaults and refuses anything unknown or unsafe, so a typo is not silently ignored. */
export function parseConfig(input: unknown): Config {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("config must be a JSON object");
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!(key in DEFAULTS)) throw new Error(`unknown config key: ${key}`);
  const config = { ...DEFAULTS, ...raw } as Config;

  for (const key of ["socketPath", "stateDir", "backupDir", "liveDir"] as const) {
    const value = config[key];
    if (value === null && key === "liveDir") continue;
    if (typeof value !== "string" || !path.isAbsolute(value) || path.normalize(value) !== value || value === "/") throw new Error(`${key} must be a clean absolute path`);
  }
  for (const key of ["backupLimitBytes", "keepBackups", "healthTimeoutSec", "healthMaxSec", "stableSec", "checkIntervalHours"] as const) {
    if (!Number.isSafeInteger(config[key]) || config[key] < 1) throw new Error(`${key} must be a positive whole number`);
  }
  if (config.socketGid !== null && (!Number.isSafeInteger(config.socketGid) || config.socketGid < 0)) throw new Error("socketGid must be a group id");
  if (config.liveOwner !== null && !/^[a-z_][a-z0-9_-]{0,31}$/.test(String(config.liveOwner))) throw new Error("liveOwner must be a user name");
  if ((config.liveDir === null) !== (config.liveOwner === null)) throw new Error("liveDir and liveOwner go together");
  if (config.liveOwner === "root") throw new Error("liveOwner must not be root: code from the repository never runs as root");
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(String(config.panelProject))) throw new Error("panelProject must be a Compose project name");
  if (typeof config.dryRunHost !== "boolean") throw new Error("dryRunHost must be true or false");
  if (config.onlyContainers !== null && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,}$/.test(String(config.onlyContainers))) throw new Error("onlyContainers must be a name prefix");
  if (config.dryRunHost && config.onlyContainers === null) throw new Error("dryRunHost needs onlyContainers: a test install must not update real containers");
  if (!["auto", "systemd", "process"].includes(config.jobRunner)) throw new Error("jobRunner must be auto, systemd or process");
  if (!Array.isArray(config.insecureRegistries) || config.insecureRegistries.some((r) => !/^127\.0\.0\.1:\d+$/.test(String(r)))) throw new Error("insecureRegistries may only hold 127.0.0.1:<port>");
  if (config.insecureRegistries.length > 0 && !config.dryRunHost) throw new Error("insecureRegistries is for test installs (dryRunHost) only");
  return config;
}

export const loadConfig = (): Config => parseConfig(JSON.parse(readFileSync(configPath(), "utf8")));
