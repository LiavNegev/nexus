import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { hasApt, rebootRequired, refreshLists, simulateUpgrade, upgrade } from "./apt.ts";
import { componentStates, containersBack, runningContainers, updateCloudflared, updateDocker, updateNexus } from "./components.ts";
import type { Config } from "./config.ts";
import { recoverUpdate, updateContainer, type Outcome } from "./container-update.ts";
import { inspectImages, listContainers } from "./docker.ts";
import { must, run, sleep } from "./exec.ts";
import { isActive, jobContext, writeAtomic, type JobContext, type JobStore } from "./jobs.ts";
import { imageVersion } from "./parse.ts";
import { describeAll, planContainer, type CachedImage, type ImageCache } from "./plan.ts";
import { registryFor } from "./registry.ts";
import { JobError, type DebianUpdates, type JobStep, type ServerComponent } from "./types.ts";

/** Results of the last check; the page is drawn from this, so opening it asks nobody anything. */
export interface Cache {
  checkedAt: string | null;
  images: ImageCache;
  components: ServerComponent[];
  debian: DebianUpdates | null;
}

const cacheFile = (config: Config) => path.join(config.stateDir, "cache.json");
export function readCache(config: Config): Cache {
  try {
    return JSON.parse(readFileSync(cacheFile(config), "utf8")) as Cache;
  } catch {
    return { checkedAt: null, images: {}, components: [], debian: null };
  }
}
const writeCache = (config: Config, cache: Cache) => writeAtomic(cacheFile(config), cache);

const DONE: Outcome = { status: "succeeded", error: null };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs one job to its end. The only place that decides a job's final state. */
export async function runJob(config: Config, store: JobStore, id: string): Promise<void> {
  const job = store.get(id);
  if (!job) throw new Error("no such job");
  const ctx = jobContext(store, job);
  job.status = "running";
  store.save(job);
  let outcome: Outcome;
  try {
    outcome = job.recovering ? await recover(config, ctx) : await perform(config, ctx);
  } catch (error) {
    ctx.log.line(message(error));
    outcome = { status: "failed", error: error instanceof JobError ? error.code : "command_failed" };
  }
  ctx.log.flush();
  if (job.recovering) store.finish(job, "interrupted", outcome.error === "rollback_failed" ? "rollback_failed" : null);
  else store.finish(job, outcome.status, outcome.error);
}

async function recover(config: Config, ctx: JobContext): Promise<Outcome> {
  // Right after a boot Docker may still be starting.
  for (let attempt = 0; attempt < 60 && (await run("docker", ["version"]).catch(() => ({ code: 1 }))).code !== 0; attempt++) await sleep(2000);
  const outcome = (await recoverUpdate(config, ctx)) ?? DONE;
  for (const item of ctx.job.items) if (item.status === "running" || item.status === "queued") Object.assign(item, item.status === "running" ? { status: "failed", error: outcome.error } : { status: "skipped" });
  return outcome;
}

async function perform(config: Config, ctx: JobContext): Promise<Outcome> {
  const { job } = ctx;
  switch (job.kind) {
    case "check":
      return check(config, ctx);
    case "container_update":
      return updateContainer(config, readCache(config).images, ctx, job.target!, job.acceptWarnings);
    case "container_update_all":
      return updateAll(config, ctx);
    case "component_update": {
      const steps: JobStep[] = job.target === "nexus" ? ["checking", "backing_up", "pulling", "building", "starting", "health_check"] : ["checking", "installing", "starting", "health_check"];
      if (config.dryRunHost) return pretend(ctx, steps, `updating ${job.target}`);
      const outcome = job.target === "nexus" ? await updateNexus(config, ctx) : job.target === "cloudflared" ? await updateCloudflared(config, ctx) : await updateDocker(ctx);
      await refreshHostState(config, ctx);
      return outcome;
    }
    case "debian_upgrade":
      return config.dryRunHost ? pretend(ctx, ["checking", "installing", "health_check"], "installing Debian updates") : debianUpgrade(config, ctx);
    case "reboot":
    case "shutdown":
      return config.dryRunHost ? pretend(ctx, ["waiting_for_host"], job.kind) : power(ctx, job.kind);
  }
}

/** Test installs: the same steps, but nothing on the host changes, and the log says so. */
async function pretend(ctx: JobContext, steps: JobStep[], what: string): Promise<Outcome> {
  ctx.log.line(`[dry run] Pretending: ${what}. Nothing on the server is changed.`);
  for (const [index, step] of steps.entries()) {
    ctx.step(step, Math.round((index / steps.length) * 100));
    ctx.log.line(`[dry run] ${step}`);
    await sleep(1000);
  }
  return DONE;
}

async function check(config: Config, ctx: JobContext): Promise<Outcome> {
  const cache = readCache(config);
  ctx.step("checking", 5);
  let error: string | null = null;
  // Without Docker the packages can still be checked.
  const containers = await listContainers(config).catch(() => {
    ctx.log.line("Docker does not answer; the images were not checked.");
    error = "command_failed";
    return [];
  });
  const images = new Map((await inspectImages(containers.map((c) => c.Image))).map((i) => [i.Id, i]));
  // Images built here were never pulled: no registry knows them, so none is asked.
  const names = [...new Set(containers.filter((c) => images.get(c.Image)?.RepoDigests?.length).map((c) => c.Config.Image))];
  const results: ImageCache = error ? cache.images : {};
  let done = 0;
  const queue = [...names];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const known = cache.images[name];
      const local = containers.filter((c) => c.Config.Image === name).flatMap((c) => images.get(c.Image)?.RepoDigests ?? []);
      const registry = registryFor(name, config);
      if (registry) results[name] = await lookUp(registry, known, local).catch((error: unknown): CachedImage => ({ ...(known ?? { digest: null, version: null, env: [], labels: {} }), error: message(error).slice(0, 200) }));
      const problem = results[name]?.error;
      if (problem) ctx.log.line(`${name}: ${problem}`);
      ctx.step("checking", 5 + Math.round((++done / names.length) * 60));
    }
  }));
  ctx.log.line(`Checked ${names.length} images.`);
  await removeOldHelperTags(ctx);

  let listsFresh = false;
  if (hasApt() && !config.dryRunHost) {
    // The rest of the check is still useful without fresh package lists.
    try {
      await refreshLists(ctx.log);
      listsFresh = true;
    } catch (e) {
      ctx.log.line(message(e));
      error = "command_failed";
    }
  }
  ctx.step("checking", 85);
  const now = new Date().toISOString();
  const debian = hasApt() ? await simulateUpgrade(config.dryRunHost || !listsFresh ? (cache.debian?.checkedAt ?? null) : now) : null;
  writeCache(config, { checkedAt: now, images: results, components: await componentStates(config, !config.dryRunHost), debian });
  ctx.log.line(`Debian: ${debian?.packages.length ?? 0} packages can be updated.`);
  return error ? { status: "failed", error } : DONE;
}

async function lookUp(registry: NonNullable<ReturnType<typeof registryFor>>, known: CachedImage | undefined, local: string[]): Promise<CachedImage> {
  const digest = await registry.digest();
  if (known?.digest === digest && known.version) return { ...known, error: null };
  // Already running it: no need for the details, and Docker Hub counts those requests.
  if (local.length > 0 && local.every((entry) => entry.endsWith(`@${digest}`))) return { digest, version: null, env: [], labels: {}, error: null };
  const remote = await registry.describe(digest);
  const version = /(_|^)(MAJOR|VERSION)$/;
  return {
    digest, version: imageVersion(remote.labels, digest), error: null,
    env: remote.env.filter((entry) => version.test(entry.split("=")[0]!)),
    labels: Object.fromEntries(Object.entries(remote.labels).filter(([key]) => key === "org.opencontainers.image.version")),
  };
}

/** Tags left behind because another container still used the old image; removable once it does not. */
async function removeOldHelperTags(ctx: JobContext): Promise<void> {
  const { stdout } = await run("docker", ["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", "nexus-host-rollback"]);
  for (const tag of stdout.split("\n").filter((t) => t.startsWith("nexus-host-rollback:"))) {
    const job = ctx.store.get(tag.slice("nexus-host-rollback:".length).replace(/-\d+$/, ""));
    // After a failed rollback the tag is the way back: it stays until the owner has repaired it.
    if (job && !isActive(job) && job.error !== "rollback_failed" && !job.items.some((i) => i.error === "rollback_failed")) await run("docker", ["image", "rm", "--", tag]);
  }
}

/** After a component changed: read the versions again, without going online. */
async function refreshHostState(config: Config, ctx: JobContext): Promise<void> {
  try {
    const cache = readCache(config);
    writeCache(config, { ...cache, components: await componentStates(config, false), debian: hasApt() ? await simulateUpgrade(cache.debian?.checkedAt ?? null) : null });
  } catch (error) {
    ctx.log.line(`The list of updates could not be refreshed: ${message(error)}`);
  }
}

async function updateAll(config: Config, ctx: JobContext): Promise<Outcome> {
  const { job, store } = ctx;
  const cache = readCache(config).images;
  let first: Outcome = DONE;
  for (const [index, item] of job.items.entries()) {
    item.status = "running";
    job.progressPct = Math.round((index / job.items.length) * 100);
    store.save(job);
    const now = (await describeAll(config, cache)).find((c) => c.name === item.name);
    let outcome: Outcome | null = null;
    // Measured only now: a container that turns out to need a confirmation is left for the person.
    if (now?.status === "available" && now.blocked === null) {
      const plan = (await planContainer(config, cache, item.name))?.plan.container;
      if (plan && plan.blocked === null && plan.warnings.length === 0) outcome = await updateContainer(config, cache, ctx, item.name, []);
      else ctx.log.line(`${item.name}: skipped, it needs its own confirmation (${plan?.blocked ?? plan?.warnings.join(", ") ?? "gone"}).`);
    } else ctx.log.line(`${item.name}: skipped, nothing to update.`);
    Object.assign(item, outcome ?? { status: "skipped", error: null });
    store.save(job);
    if (outcome && outcome.status !== "succeeded" && (first.status === "succeeded" || outcome.error === "rollback_failed")) first = outcome;
  }
  return first;
}

async function debianUpgrade(config: Config, ctx: JobContext): Promise<Outcome> {
  const { log } = ctx;
  ctx.step("checking", 5);
  await refreshLists(log);
  const plan = await simulateUpgrade(new Date().toISOString());
  writeCache(config, { ...readCache(config), debian: plan });
  if (plan.blocked) throw new JobError(plan.blocked, plan.blocked === "would_remove" ? "Stopped before any change: the upgrade would remove packages." : "Stopped before any change: this would move to another Debian release.");
  if (plan.packages.length === 0) {
    log.line("Everything is up to date.");
    return DONE;
  }
  log.line(`Installing ${plan.packages.length} packages.`);
  const before = await runningContainers().catch(() => []);
  ctx.step("installing", 20);
  let outcome = DONE;
  try {
    await upgrade(log);
  } catch (error) {
    log.line(message(error));
    outcome = { status: "failed", error: error instanceof JobError ? error.code : "command_failed" };
  }
  if (plan.restartsDocker && before.length > 0) {
    ctx.step("health_check", 90);
    const after = await containersBack(before, ctx);
    if (after.missing.length > 0) {
      log.line(`These containers do not run after the upgrade: ${after.missing.join(", ")}.`);
      if (outcome.status === "succeeded") outcome = { status: "failed", error: "health_check_failed" };
    }
  }
  await refreshHostState(config, ctx);
  if (rebootRequired()) log.line("A reboot is needed to finish (a new kernel is installed).");
  return outcome;
}

/** Reboot or shut down, a few seconds later so the panel can still show that it started. */
async function power(ctx: JobContext, kind: "reboot" | "shutdown"): Promise<Outcome> {
  ctx.step("waiting_for_host", 50);
  ctx.log.line(kind === "reboot" ? "Rebooting in 5 seconds." : "Shutting down in 5 seconds.");
  await must("systemd-run", ["--collect", "--quiet", "--on-active=5", "--timer-property=AccuracySec=1s", "--", "systemctl", kind === "reboot" ? "reboot" : "poweroff"]);
  // The job ends with the machine; at the next start the changed boot id marks it as succeeded.
  await sleep(10 * 60_000);
  throw new JobError("command_failed", "The server did not go down.");
}

export const cacheExists = (config: Config) => existsSync(cacheFile(config));
