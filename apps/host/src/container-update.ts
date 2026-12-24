import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { backupMounts, dumpPostgres, newBackupFolder, RESERVE_BYTES, restoreMounts, rotateBackups, size, writeManifest } from "./backup.ts";
import type { Config } from "./config.ts";
import { compose, composeRef, inspectContainer, inspectImage, isUp, listContainers, nameOf, secretsOf, type ComposeRef, type Container } from "./docker.ts";
import { must, run, sleep } from "./exec.ts";
import { writeAtomic, type JobContext, type JobLog } from "./jobs.ts";
import { freeBytes } from "./mounts.ts";
import { imageVersion, sameDatabaseMajor } from "./parse.ts";
import { composeService, planContainer, type ImageCache } from "./plan.ts";
import { JobError, type Warning } from "./types.ts";

// One container update (ADR-028). Order: plan, pull, database guard, dump, stop, copy the data,
// recreate, wait for health. From the pull on, every failure either puts the old container back
// or ends as rollback_failed. What is needed for that is on disk (undo.json) before each step
// that changes something, so a job cut off by a crash can be undone at the next start.

export interface Outcome {
  status: "succeeded" | "failed" | "rolled_back";
  error: string | null;
}

interface Undo {
  name: string;
  phase: "pulled" | "stopped" | "recreated";
  containerId: string;
  imageId: string;
  /** Image name in the Compose file, and what it pointed to before the pull (null = nothing). */
  ref: string;
  refBefore: string | null;
  helperTag: string;
  compose: ComposeRef;
  dependents: ComposeRef[];
  wasUp: boolean;
  /** An update is not blamed for a container that was already unhealthy. */
  wasHealthy: boolean;
  backup: string | null;
}

const MINUTE = 60_000;
const undoFile = (ctx: JobContext) => path.join(ctx.store.folder(ctx.job.id), "undo.json");
const saveUndo = (ctx: JobContext, undo: Undo) => writeAtomic(undoFile(ctx), undo);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function updateContainer(config: Config, cache: ImageCache, ctx: JobContext, name: string, accepted: readonly Warning[]): Promise<Outcome> {
  const { log } = ctx;
  let undo: Undo | null = null;
  try {
    ctx.step("checking", 2);
    const full = await planContainer(config, cache, name);
    if (!full) throw new JobError("command_failed", `${name} does not exist any more.`);
    const { plan, own, image, mounts } = full;
    log.hide(secretsOf(own.Config.Env));
    if (plan.container.blocked || !full.compose || !image) throw new JobError(plan.container.blocked === "database_major" ? "database_major" : "command_failed", `${name} cannot be updated: ${plan.container.blocked ?? "its image is gone"}.`);
    const missing = plan.container.warnings.filter((w) => !accepted.includes(w));
    if (missing.length > 0) throw new JobError("command_failed", `Something changed since the confirmation (${missing.join(", ")}). Open the update again.`);
    // Found out now, while the old container still runs, instead of after it was removed.
    if (!(await composeService(full.compose))) throw new JobError("command_failed", "The Compose file has an error; nothing was changed.");
    const free = freeBytes(config.backupDir);
    if (free < plan.backupBytes + RESERVE_BYTES) throw new JobError("no_space", `Not enough free space: ${size(free)} free, ${size(plan.backupBytes)} to back up and ${size(RESERVE_BYTES)} in reserve.`);
    await checkDependents(full.dependents);

    log.line(`${name}: ${plan.container.currentVersion ?? "unknown version"}, image ${full.ref}`);
    const refBefore = (await inspectImage(full.ref))?.Id ?? null;
    const helperTag = `nexus-host-rollback:${ctx.job.id}-${ctx.job.items.findIndex((i) => i.name === name) + 1}`;
    // Named, so a prune cannot remove the old image while the update runs.
    await must("docker", ["tag", own.Image, helperTag]);
    undo = {
      name, phase: "pulled", containerId: own.Id, imageId: own.Image, ref: full.ref, refBefore, helperTag,
      compose: full.compose, dependents: full.dependents.map((d) => composeRef(d.Config.Labels)).filter((d) => d !== null),
      wasUp: isUp(own), wasHealthy: !own.State.Health || own.State.Health.Status === "healthy", backup: null,
    };
    saveUndo(ctx, undo);

    ctx.step("pulling", 8);
    // Before the stop: the download is the long part and needs no downtime.
    const pulled = await run("docker", ["pull", "--", full.ref], { log, timeoutMs: 60 * MINUTE }).catch((error: unknown) => ({ code: 1, error }));
    if (pulled.code !== 0) throw new JobError("pull_failed", "The new image could not be downloaded.");
    const next = await inspectImage(full.ref);
    if (!next) throw new JobError("pull_failed", "The new image is not there after the download.");
    if (next.Id === own.Image) {
      log.line("Already the newest image; nothing to do.");
      await cleanUp(ctx, undo);
      return { status: "succeeded", error: null };
    }
    if (!sameDatabaseMajor({ ref: own.Config.Image, env: image.Config?.Env, labels: image.Config?.Labels }, { ref: full.ref, env: next.Config?.Env, labels: next.Config?.Labels })) {
      throw new JobError("database_major", "The new image is another major version of the database, or its version cannot be determined. Its data would need a migration, so it is not updated.");
    }
    log.line(`New version: ${imageVersion(next.Config?.Labels, next.RepoDigests?.[0] ?? next.Id)}`);

    const wantsDump = plan.databaseDump;
    const wantsTar = mounts.some((m) => m.backedUp);
    const folder = wantsDump || wantsTar ? newBackupFolder(config.backupDir, name) : null;
    let dump = null;
    if (wantsDump && folder) {
      ctx.step("backing_up", 30);
      dump = await dumpPostgres(own.Id, own.Config.Env, folder, log);
    }

    undo.phase = "stopped";
    saveUndo(ctx, undo);
    if (undo.wasUp) {
      ctx.step("stopping", 40);
      await stop(own, log);
    }
    if (folder) {
      ctx.step("backing_up", 45);
      const saved = await backupMounts(mounts, folder, log).catch((error: unknown) => {
        throw error instanceof JobError ? error : new JobError("backup_failed", `The data could not be backed up: ${message(error)}`);
      });
      writeManifest(folder, {
        container: name, image: own.Config.Image, imageId: own.Image, composeFiles: full.compose.files, takenAt: new Date().toISOString(),
        mounts: saved, notBackedUp: mounts.filter((m) => !m.backedUp).map(({ source, destination, reason }) => ({ source, destination, reason })), dump,
      });
      undo.backup = folder;
      log.line(`Backup verified: ${folder}`);
      for (const old of rotateBackups(config.backupDir, name, config.keepBackups)) log.line(`Removed old backup ${old}.`);
    }

    undo.phase = "recreated";
    saveUndo(ctx, undo);
    ctx.step("starting", 65);
    await recreate(undo.compose, undo.wasUp, false, log);
    ctx.step("health_check", 75);
    await verify(config, undo, next.Id, undo.wasHealthy, log);
    await recreateDependents(undo, log);
    await cleanUp(ctx, undo);
    log.line(`${name} is updated.`);
    return { status: "succeeded", error: null };
  } catch (error) {
    const code = error instanceof JobError ? error.code : "command_failed";
    log.line(message(error));
    if (!undo) return { status: "failed", error: code };
    return undoUpdate(config, ctx, undo, code);
  }
}

/** Puts the old container back, as far as the update got. */
async function undoUpdate(config: Config, ctx: JobContext, undo: Undo, code: string): Promise<Outcome> {
  const { log } = ctx;
  try {
    if (undo.phase !== "pulled") ctx.step("rolling_back", 85);
    // The name goes back to the old image, so a later "compose up" by hand does not bring the new one.
    if (undo.phase === "recreated") await must("docker", ["tag", undo.imageId, undo.ref]);
    else if (undo.refBefore) await must("docker", ["tag", undo.refBefore, undo.ref]);
    else await run("docker", ["image", "rm", "--", undo.ref]);

    if (undo.phase === "stopped" && undo.wasUp) {
      log.line("Starting the old container again.");
      await must("docker", ["start", undo.containerId], { timeoutMs: 2 * MINUTE });
      await verify(config, undo, undo.imageId, undo.wasHealthy, log);
    }
    if (undo.phase === "recreated") {
      log.line("Going back to the old version.");
      for (const c of await serviceContainers(undo.compose)) if (isUp(c)) await stop(c, log);
      if (undo.backup) await restoreMounts(undo.backup, log);
      await recreate(undo.compose, undo.wasUp, true, log);
      await verify(config, undo, undo.imageId, undo.wasHealthy, log);
      await recreateDependents(undo, log);
    }
    await cleanUp(ctx, undo);
    log.line(undo.phase === "pulled" ? "Nothing was changed; the old container kept running." : "The old version runs again.");
    return { status: undo.phase === "recreated" ? "rolled_back" : "failed", error: code };
  } catch (error) {
    // The helper tag and undo.json stay: they are what a manual repair needs.
    log.line(`ROLLBACK FAILED: ${message(error)}`);
    log.line(`The old image is kept as ${undo.helperTag}.${undo.backup ? ` The data is in ${undo.backup}.` : ""}`);
    return { status: "failed", error: "rollback_failed" };
  }
}

/** Finishes what a cut-off job left behind. Returns false when there was nothing to undo. */
export async function recoverUpdate(config: Config, ctx: JobContext): Promise<Outcome | null> {
  if (!existsSync(undoFile(ctx))) return null;
  const undo = JSON.parse(readFileSync(undoFile(ctx), "utf8")) as Undo;
  ctx.log.line(`The update of ${undo.name} was cut off. Undoing it.`);
  // The backup is only used when it was finished; until then the data was not touched.
  return undoUpdate(config, ctx, undo, "command_failed");
}

async function cleanUp(ctx: JobContext, undo: Undo): Promise<void> {
  rmSync(undoFile(ctx), { force: true });
  // Without --force: Docker refuses when another container still needs the image.
  await run("docker", ["image", "rm", "--", undo.helperTag]);
}

async function stop(c: Container, log: JobLog): Promise<void> {
  // Longer than Docker's 10 s default: a database or game server may still be writing.
  const seconds = Math.max(c.Config.StopTimeout ?? 60, 1);
  log.line(`Stopping ${nameOf(c)}.`);
  await must("docker", ["stop", "-t", String(seconds), c.Id], { timeoutMs: seconds * 1000 + MINUTE });
}

async function recreate(ref: ComposeRef, start: boolean, force: boolean, log: JobLog): Promise<void> {
  const args = ["up", start ? "--detach" : "--no-start", "--no-deps", "--no-build", "--pull", "never", ...(force ? ["--force-recreate"] : []), "--", ref.service];
  const result = await compose(ref, args, { log, timeoutMs: 10 * MINUTE });
  if (result.code !== 0) throw new JobError("command_failed", "Docker Compose could not create the container.");
}

const serviceContainers = async (ref: ComposeRef) =>
  (await listContainers({ onlyContainers: null })).filter((c) => {
    const found = composeRef(c.Config.Labels);
    return found?.project === ref.project && found.service === ref.service;
  });

/** Right image, and healthy (or left stopped, as it was). */
async function verify(config: Config, undo: Undo, imageId: string, mustBeHealthy: boolean, log: JobLog): Promise<void> {
  const found = await serviceContainers(undo.compose);
  if (found.length !== 1) throw new JobError("health_check_failed", "The container is not there.");
  if (found[0]!.Image !== imageId) throw new JobError("command_failed", "The container does not run the expected image.");
  if (!undo.wasUp) return log.line("The container was stopped before and stays stopped.");
  await waitHealthy(config, found[0]!.Id, mustBeHealthy, log);
}

/** Longest wait: what the image asks for, between the configured default and maximum. */
export function healthTimeoutMs(config: Pick<Config, "healthTimeoutSec" | "healthMaxSec">, check: { StartPeriod?: number; Interval?: number; Timeout?: number; Retries?: number } | null | undefined): number {
  const seconds = (nanoseconds: number | undefined, fallback: number) => (nanoseconds ? nanoseconds / 1e9 : fallback);
  const wanted = seconds(check?.StartPeriod, 0) + (check?.Retries || 3) * (seconds(check?.Interval, 30) + Math.min(seconds(check?.Timeout, 30), 30)) + 10;
  return Math.min(config.healthMaxSec, Math.max(config.healthTimeoutSec, wanted)) * 1000;
}

export async function waitHealthy(config: Pick<Config, "healthTimeoutSec" | "healthMaxSec" | "stableSec">, id: string, mustBeHealthy: boolean, log: JobLog): Promise<void> {
  const first = await inspectContainer(id);
  if (!first) throw new JobError("health_check_failed", "The container is gone.");
  const hasCheck = Boolean(first.State.Health) && mustBeHealthy;
  const check = (first.Config as { Healthcheck?: { StartPeriod?: number } }).Healthcheck;
  const deadline = Date.now() + (hasCheck ? healthTimeoutMs(config, check) : config.healthTimeoutSec * 1000 + config.stableSec * 1000);
  log.line(hasCheck ? "Waiting for the health check." : `No health check to rely on: watching it run for ${config.stableSec} seconds.`);
  let stableSince = Date.now();
  let last = `${first.State.StartedAt}/${first.RestartCount}`;
  while (Date.now() < deadline) {
    const c = await inspectContainer(id);
    if (!c) throw new JobError("health_check_failed", "The container is gone.");
    if (["exited", "dead"].includes(c.State.Status)) throw new JobError("health_check_failed", `The container stopped by itself (exit code ${c.State.ExitCode}).`);
    if (c.RestartCount - first.RestartCount >= 3) throw new JobError("health_check_failed", "The container keeps restarting.");
    const now = `${c.State.StartedAt}/${c.RestartCount}`;
    if (now !== last || c.State.Status !== "running") {
      last = now;
      stableSince = Date.now();
    }
    if (hasCheck && c.State.Health?.Status === "healthy") return log.line("Healthy.");
    if (!hasCheck && Date.now() - stableSince >= config.stableSec * 1000) return log.line("Still running, no restarts.");
    await sleep(1000);
  }
  throw new JobError("health_check_failed", hasCheck ? "The container did not become healthy in time." : "The container does not stay up.");
}

/**
 * Containers on this one's network are recreated too. They must come back as they are: when the
 * local copy of their image name is already a newer one, recreating would update them unasked.
 */
async function checkDependents(dependents: readonly Container[]): Promise<void> {
  for (const dependent of dependents) {
    const ref = composeRef(dependent.Config.Labels);
    const service = ref && (await composeService(ref));
    if (!service || (await inspectImage(service.image))?.Id !== dependent.Image) throw new JobError("command_failed", `${nameOf(dependent)} shares this container's network and has an update of its own waiting. Update it first.`);
  }
}

async function recreateDependents(undo: Undo, log: JobLog): Promise<void> {
  for (const ref of undo.dependents) {
    log.line(`Restarting ${ref.service}, which uses this container's network.`);
    await recreate(ref, true, true, log);
  }
}
