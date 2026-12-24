import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import { must, run, type RunOptions } from "./exec.ts";
import type { JobLog } from "./jobs.ts";
import { newerKernelInstalled, parseAptPolicy, parseAptSimulation } from "./parse.ts";
import { JobError, type DebianUpdates } from "./types.ts";

const MINUTE = 60_000;
/** Never asks a question; keeps configuration files the owner changed; only lists services to restart. */
const APT_ENV = { DEBIAN_FRONTEND: "noninteractive", NEEDRESTART_MODE: "l", APT_LISTCHANGES_FRONTEND: "none", LC_ALL: "C" };
const WAIT_FOR_LOCK = ["-o", "DPkg::Lock::Timeout=120"];
const KEEP_CONFIG = ["-o", "Dpkg::Options::=--force-confdef", "-o", "Dpkg::Options::=--force-confold"];

const apt = (args: string[], options: RunOptions = {}) => run("apt-get", args, { ...options, env: APT_ENV });

export const hasApt = () => existsSync("/usr/bin/apt-get");

function debianMajor(): string | null {
  const release = readFileSync("/etc/os-release", "utf8");
  return /^ID=debian$/m.test(release) ? (/^VERSION_ID="?(\d+)/m.exec(release)?.[1] ?? null) : null;
}

export async function refreshLists(log: JobLog): Promise<void> {
  log.line("Downloading the package lists.");
  const result = await apt([...WAIT_FOR_LOCK, "update"], { log, timeoutMs: 10 * MINUTE });
  if (result.code !== 0) throw new JobError("command_failed", "The package lists could not be downloaded.");
}

export function rebootRequired(): boolean {
  if (existsSync("/run/reboot-required")) return true;
  try {
    return newerKernelInstalled(readdirSync("/boot"), os.release());
  } catch {
    return false;
  }
}

/** What an upgrade would do. Changes nothing, needs no root. */
export async function simulateUpgrade(checkedAt: string | null): Promise<DebianUpdates> {
  const output = await must("apt-get", ["-s", "--with-new-pkgs", "upgrade"], { env: APT_ENV, timeoutMs: 2 * MINUTE });
  return { checkedAt: checkedAt ?? listsDate(), ...parseAptSimulation(output, debianMajor()), rebootRequired: rebootRequired() };
}

function listsDate(): string | null {
  try {
    return statSync("/var/lib/apt/lists/partial").mtime.toISOString();
  } catch {
    return null;
  }
}

/** The real upgrade. --no-remove makes apt itself refuse if removing became necessary meanwhile. */
export async function upgrade(log: JobLog): Promise<void> {
  const result = await apt(["-y", "--with-new-pkgs", "--no-remove", ...WAIT_FOR_LOCK, ...KEEP_CONFIG, "upgrade"], { log, timeoutMs: 120 * MINUTE });
  if (result.code !== 0) throw new JobError("command_failed", `apt-get upgrade failed (exit code ${result.code}).`);
}

export async function policy(names: string[]) {
  const { stdout } = await run("apt-cache", ["policy", "--", ...names], { env: APT_ENV });
  return parseAptPolicy(stdout);
}

/** Upgrades only these installed packages, after a simulation showed that nothing is removed. */
export async function upgradePackages(names: string[], log: JobLog): Promise<void> {
  const args = ["--only-upgrade", "--no-remove", "install", "--", ...names];
  const plan = parseAptSimulation(await must("apt-get", ["-s", ...args], { env: APT_ENV }).catch(() => {
    throw new JobError("would_remove", "apt cannot upgrade these packages without removing others.");
  }), debianMajor());
  if (plan.blocked) throw new JobError(plan.blocked, "The upgrade would remove packages or change the Debian release.");
  const result = await apt(["-y", ...WAIT_FOR_LOCK, ...KEEP_CONFIG, ...args], { log, timeoutMs: 30 * MINUTE });
  if (result.code !== 0) throw new JobError("command_failed", `apt-get install failed (exit code ${result.code}).`);
}

/** Back to exact older versions, if the repositories still offer them. */
export async function downgrade(versions: Map<string, string>, log: JobLog): Promise<boolean> {
  const wanted = [...versions].map(([name, version]) => `${name}=${version}`);
  const result = await apt(["-y", "--allow-downgrades", "--no-remove", ...WAIT_FOR_LOCK, ...KEEP_CONFIG, "install", "--", ...wanted], { log, timeoutMs: 30 * MINUTE });
  return result.code === 0;
}
