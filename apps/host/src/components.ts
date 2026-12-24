import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { downgrade, hasApt, policy, refreshLists, upgradePackages } from "./apt.ts";
import type { Config } from "./config.ts";
import { waitHealthy, type Outcome } from "./container-update.ts";
import { inspectContainer, isUp, listContainers, nameOf } from "./docker.ts";
import { must, run, runAsOwner, sleep } from "./exec.ts";
import type { JobContext } from "./jobs.ts";
import { envMap } from "./parse.ts";
import { JobError, type ComponentId, type ServerComponent } from "./types.ts";

const MINUTE = 60_000;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const failure = (error: unknown): Outcome => ({ status: "failed", error: error instanceof JobError ? error.code : "command_failed" });

// ---------------------------------------------------------------- state

async function git(config: Config, args: string[], timeoutMs = MINUTE): Promise<string> {
  const result = await runAsOwner(config, "git", args, { timeoutMs });
  if (result.code !== 0) throw new Error(`git ${args[0]} failed`);
  return result.stdout.trim();
}

/** Compares the live checkout with its branch on the server it was cloned from. */
export async function nexusState(config: Config, fetch: boolean): Promise<ServerComponent> {
  const state: ServerComponent = { id: "nexus", installed: config.liveDir !== null && existsSync(config.liveDir), status: "unknown", currentVersion: null, newVersion: null, blocked: null };
  if (!state.installed) return state;
  if (!existsSync(path.join(config.liveDir!, ".git"))) return { ...state, blocked: "not_git" };
  if (fetch) await git(config, ["fetch", "--quiet"], 2 * MINUTE);
  state.currentVersion = await git(config, ["rev-parse", "--short", "HEAD"]);
  const upstream = await git(config, ["rev-parse", "--short", "@{upstream}"]).catch(() => null);
  if (!upstream) return { ...state, blocked: "not_fast_forward" }; // a detached checkout, or a branch without a remote
  const [ahead = 0, behind = 0] = (await git(config, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"])).split(/\s+/).map(Number);
  state.status = behind > 0 ? "available" : "current";
  if (behind > 0) state.newVersion = upstream;
  if ((await git(config, ["status", "--porcelain"])) !== "") state.blocked = "local_changes";
  else if (ahead > 0) state.blocked = "not_fast_forward";
  return state;
}

const DOCKER_PACKAGES = ["docker.io", "docker-cli", "containerd", "runc", "docker-compose", "docker-buildx"];

/** Installed packages of a component with their versions; `main` gives the version shown. */
async function packageState(id: ComponentId, main: string, names: string[]) {
  const versions = hasApt() ? await policy(names) : new Map<string, { installed: string | null; candidate: string | null }>();
  const installed = names.filter((n) => versions.get(n)?.installed);
  const newer = installed.filter((n) => versions.get(n)!.candidate && versions.get(n)!.candidate !== versions.get(n)!.installed);
  const shown = newer.includes(main) ? main : (newer[0] ?? main);
  const component: ServerComponent = {
    id, installed: installed.includes(main),
    status: !installed.includes(main) ? "unknown" : newer.length > 0 ? "available" : "current",
    currentVersion: versions.get(shown)?.installed ?? null,
    newVersion: newer.length > 0 ? versions.get(shown)!.candidate : null,
    blocked: null,
  };
  return { component, installed, versions: new Map(installed.map((n) => [n, versions.get(n)!.installed!])) };
}

export async function componentStates(config: Config, fetch: boolean): Promise<ServerComponent[]> {
  const nexus = await nexusState(config, fetch).catch(async (): Promise<ServerComponent> => ({ ...(await nexusState(config, false).catch(() => ({ id: "nexus" as const, installed: true, currentVersion: null, newVersion: null, blocked: null }))), status: "unknown" }));
  return [nexus, (await packageState("cloudflared", "cloudflared", ["cloudflared"])).component, (await packageState("docker", "docker.io", DOCKER_PACKAGES)).component];
}

// ---------------------------------------------------------------- cloudflared

/** Running now and still the same process some seconds later (a crash loop looks "active" in between). */
async function serviceStable(unit: string): Promise<boolean> {
  const read = async () => (await run("systemctl", ["show", "--property=ActiveState,NRestarts,MainPID", "--", unit])).stdout;
  for (let attempt = 0; attempt < 6; attempt++) {
    const before = await read();
    await sleep(10_000);
    if (before.includes("ActiveState=active") && before === (await read())) return true;
  }
  return false;
}

export async function updateCloudflared(config: Config, ctx: JobContext): Promise<Outcome> {
  const { log } = ctx;
  let saved: string | null = null;
  let binary = "";
  let before = "";
  try {
    ctx.step("checking", 5);
    await refreshLists(log);
    const state = await packageState("cloudflared", "cloudflared", ["cloudflared"]);
    if (!state.component.installed) throw new JobError("command_failed", "cloudflared is not installed as a package.");
    before = state.versions.get("cloudflared")!;
    if (state.component.status !== "available") {
      log.line(`cloudflared ${before} is the newest version.`);
      return { status: "succeeded", error: null };
    }
    ctx.step("backing_up", 20);
    binary = (await must("dpkg-query", ["--listfiles", "cloudflared"])).split("\n").find((f) => /^\/usr\/(local\/)?bin\/cloudflared$/.test(f)) ?? "";
    if (!binary) throw new JobError("backup_failed", "The cloudflared program was not found.");
    const folder = path.join(config.backupDir, "_cloudflared");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    copyFileSync(binary, path.join(folder, "cloudflared.previous"));
    saved = path.join(folder, "cloudflared.previous");
    log.line(`Kept cloudflared ${before} in ${saved}.`);
    ctx.step("installing", 40);
    await upgradePackages(["cloudflared"], log);
    ctx.step("starting", 70);
    await must("systemctl", ["restart", "cloudflared.service"], { timeoutMs: 2 * MINUTE });
    ctx.step("health_check", 80);
    if (!(await serviceStable("cloudflared.service"))) throw new JobError("health_check_failed", "The tunnel does not stay up with the new version.");
    log.line("The tunnel runs with the new version.");
    return { status: "succeeded", error: null };
  } catch (error) {
    log.line(message(error));
    if (!saved || ctx.job.step === "backing_up") return failure(error);
    ctx.step("rolling_back", 90);
    if (!(await downgrade(new Map([["cloudflared", before]]), log).catch(() => false))) {
      // Cloudflare's repository may only offer the newest version: then the kept program goes back.
      log.line("The old package is not offered any more; putting the kept program back.");
      copyFileSync(saved, `${binary}.nexus-host`);
      renameSync(`${binary}.nexus-host`, binary);
    }
    const restarted = await run("systemctl", ["restart", "cloudflared.service"], { timeoutMs: 2 * MINUTE }).catch(() => ({ code: 1 }));
    if (restarted.code === 0 && (await serviceStable("cloudflared.service"))) {
      log.line(`cloudflared ${before} runs again.`);
      return { status: "rolled_back", error: failure(error).error };
    }
    log.line("ROLLBACK FAILED: the tunnel does not run. The panel is still reachable on the home network and Tailscale.");
    return { status: "failed", error: "rollback_failed" };
  }
}

// ---------------------------------------------------------------- docker

export interface RunningContainer {
  id: string;
  name: string;
}
export const runningContainers = async (): Promise<RunningContainer[]> =>
  (await listContainers({ onlyContainers: null })).filter(isUp).map((c) => ({ id: c.Id, name: nameOf(c) }));

/** After Docker restarted: wait for it, then for every container that ran before; start the ones left behind. */
export async function containersBack(before: RunningContainer[], ctx: JobContext): Promise<{ daemon: boolean; missing: string[] }> {
  const { log } = ctx;
  let daemon = false;
  for (let attempt = 0; attempt < 60 && !daemon; attempt++) {
    daemon = (await run("docker", ["version", "--format", "{{.Server.Version}}"], { timeoutMs: 10_000 }).catch(() => ({ code: 1 }))).code === 0;
    if (!daemon) await sleep(2000);
  }
  if (!daemon) return { daemon, missing: before.map((c) => c.name) };
  const stillDown = async () => {
    const down: RunningContainer[] = [];
    for (const c of before) {
      const found = await inspectContainer(c.id).catch(() => null);
      if (found?.State.Status !== "running") down.push(c);
    }
    return down;
  };
  let down = await stillDown();
  for (let attempt = 0; attempt < 15 && down.length > 0; attempt++) {
    await sleep(2000);
    down = await stillDown();
  }
  for (const c of down) {
    log.line(`Starting ${c.name}, which did not come back by itself.`);
    await run("docker", ["start", c.id], { timeoutMs: 2 * MINUTE }).catch(() => null);
  }
  if (down.length > 0) await sleep(5000);
  return { daemon, missing: (await stillDown()).map((c) => c.name) };
}

export async function updateDocker(ctx: JobContext): Promise<Outcome> {
  const { log } = ctx;
  let versions = new Map<string, string>();
  let before: RunningContainer[] = [];
  let changed = false;
  try {
    ctx.step("checking", 5);
    await refreshLists(log);
    const state = await packageState("docker", "docker.io", DOCKER_PACKAGES);
    if (!state.component.installed) throw new JobError("command_failed", "Docker is not installed as Debian's docker.io package.");
    versions = state.versions;
    if (state.component.status !== "available") {
      log.line("Docker is the newest version.");
      return { status: "succeeded", error: null };
    }
    before = await runningContainers();
    log.line(`${before.length} containers are running; they restart with Docker.`);
    ctx.step("installing", 25);
    changed = true;
    await upgradePackages(state.installed, log);
    ctx.step("health_check", 75);
    const after = await containersBack(before, ctx);
    if (!after.daemon) throw new JobError("health_check_failed", "Docker does not answer after the update.");
    if (after.missing.length > 0) {
      // Docker itself works: an older Docker would not bring these back.
      log.line(`Docker is updated, but these containers do not run: ${after.missing.join(", ")}.`);
      return { status: "failed", error: "health_check_failed" };
    }
    log.line("Docker is updated and every container runs again.");
    return { status: "succeeded", error: null };
  } catch (error) {
    log.line(message(error));
    if (!changed) return failure(error);
    ctx.step("rolling_back", 90);
    const restored = await downgrade(versions, log).catch(() => false);
    const after = await containersBack(before, ctx);
    if (restored && after.daemon && after.missing.length === 0) {
      log.line("The old Docker version runs again.");
      return { status: "rolled_back", error: failure(error).error };
    }
    log.line(`ROLLBACK FAILED.${restored ? "" : " The old Docker packages are not offered any more."}${after.daemon ? "" : " Docker does not answer."}${after.missing.length > 0 ? ` Not running: ${after.missing.join(", ")}.` : ""}`);
    return { status: "failed", error: "rollback_failed" };
  }
}

// ---------------------------------------------------------------- Nexus

const IMAGE_SERVICES = ["web", "worker", "app-agent"];

/** `deploy-YYYYMMDD-HHMM` in local time, the same form as the backup folders. */
export function deployTag(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `deploy-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
}

/**
 * Same steps as a deploy by hand (docs/deploy/backup-and-restore.md): verified backup, pushed tag,
 * pull, build, start, check. Every command runs as the owner of the checkout, never as root.
 */
export async function updateNexus(config: Config, ctx: JobContext): Promise<Outcome> {
  const { log } = ctx;
  const owner = async (command: string, args: string[], timeoutMs: number) => {
    const result = await runAsOwner(config, command, args, { log, timeoutMs });
    if (result.code !== 0) throw new JobError("command_failed", `${command} ${args.slice(0, 2).join(" ")} failed (exit code ${result.code}).`);
    return result;
  };
  let oldCommit = "";
  let changed = false;
  const oldImages = new Map<string, string>();
  const web = async () => {
    const found = (await listContainers({ onlyContainers: null })).find((c) => c.Config.Labels?.["com.docker.compose.project"] === config.panelProject && c.Config.Labels["com.docker.compose.service"] === "web");
    if (!found) throw new JobError("health_check_failed", "The web container is not there.");
    return found.Id;
  };
  try {
    ctx.step("checking", 3);
    const state = await nexusState(config, true);
    if (!state.installed || state.blocked) throw new JobError("command_failed", `The live checkout cannot be updated: ${state.blocked ?? "not found"}.`);
    if (state.status !== "available") {
      log.line(`Nexus ${state.currentVersion} is the newest version.`);
      return { status: "succeeded", error: null };
    }
    const envFile = path.join(config.liveDir!, ".env");
    // Real paths stay readable; anything else may be a secret, also a base64 one that starts with "/".
    if (existsSync(envFile)) log.hide([...envMap(readFileSync(envFile, "utf8").split("\n").filter((l) => /^[A-Z]\w*=/.test(l))).values()].map((v) => v.replace(/^(["'])(.*)\1$/, "$2")).filter((v) => !(v.startsWith("/") && existsSync(v)) && !v.startsWith("docker-compose") && v !== config.panelProject));
    oldCommit = await git(config, ["rev-parse", "HEAD"]);
    for (const c of await listContainers({ onlyContainers: null })) {
      const labels = c.Config.Labels ?? {};
      if (labels["com.docker.compose.project"] === config.panelProject && IMAGE_SERVICES.includes(labels["com.docker.compose.service"] ?? "")) oldImages.set(c.Config.Image, c.Image);
    }
    if (oldImages.size === 0 || [...oldImages.keys()].some((name) => name.includes("/"))) throw new JobError("command_failed", "This install does not build its images from the checkout; update it as described in the self-hosting guide.");

    ctx.step("backing_up", 8);
    const backup = await runAsOwner(config, path.join(config.liveDir!, "scripts/backup-live.sh"), [], { log, timeoutMs: 30 * MINUTE, env: { NEXUS_LIVE_DIR: config.liveDir! } });
    if (backup.code !== 0 || !/^Verified: /m.test(backup.stdout)) throw new JobError("backup_failed", "The backup is not verified; nothing was changed.");
    const tag = deployTag(new Date());
    try {
      await git(config, ["tag", "--annotate", "--message", "Live before an update from the Server page", "--", tag, oldCommit]);
      await git(config, ["push", "--quiet", "origin", `refs/tags/${tag}`], 2 * MINUTE);
    } catch (error) {
      throw new JobError("tag_push_failed", `The tag ${tag} could not be pushed (${message(error)}); nothing was changed.`);
    }
    log.line(`Tagged the live version as ${tag}.`);
    for (const [name, id] of oldImages) await must("docker", ["tag", id, `${name.split(":")[0]}:nexus-host-rollback`]);

    changed = true;
    ctx.step("pulling", 25);
    await owner("git", ["pull", "--ff-only", "--quiet"], 5 * MINUTE);
    ctx.step("building", 30);
    // `migrate` is the service that builds the image `worker` and `docker-proxy` run.
    await owner("docker", ["compose", "build", "web", "migrate", "app-agent"], 60 * MINUTE);
    ctx.step("starting", 80);
    await owner("docker", ["compose", "up", "--detach"], 15 * MINUTE);
    ctx.step("health_check", 90);
    await waitHealthy(config, await web(), true, log);
    log.line(`Nexus is updated to ${await git(config, ["rev-parse", "--short", "HEAD"])}.`);
    if (!sameHostService(config)) log.line("This version brings a newer host service. Install it with: sudo scripts/install-host-service.sh");
    return { status: "succeeded", error: null };
  } catch (error) {
    log.line(message(error));
    if (!changed) return failure(error);
    try {
      ctx.step("rolling_back", 95);
      // --keep moves back without touching files that are not part of the update; it refuses instead of losing one.
      await owner("git", ["reset", "--keep", oldCommit], MINUTE);
      for (const [name, id] of oldImages) await must("docker", ["tag", id, name]);
      await owner("docker", ["compose", "up", "--detach", "--no-build"], 15 * MINUTE);
      await waitHealthy(config, await web(), true, log);
      log.line("The old version runs again. The database keeps the new version's added tables and columns.");
      return { status: "rolled_back", error: failure(error).error };
    } catch (again) {
      log.line(`ROLLBACK FAILED: ${message(again)}. See docs/deploy/backup-and-restore.md.`);
      return { status: "failed", error: "rollback_failed" };
    }
  }
}

/** Does the checkout hold the same service version as the one running? Read as text, never run. */
function sameHostService(config: Config): boolean {
  const read = (file: string) => (existsSync(file) ? /VERSION = "([^"]+)"/.exec(readFileSync(file, "utf8"))?.[1] : undefined);
  const repo = read(path.join(config.liveDir!, "apps/host/src/config.ts"));
  return repo === undefined || repo === read(path.join(import.meta.dirname, "config.ts"));
}
