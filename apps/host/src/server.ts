import { spawn } from "node:child_process";
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { hasApt, rebootRequired } from "./apt.ts";
import { configPath, VERSION, type Config } from "./config.ts";
import { baseEnv, isRoot, must, run } from "./exec.ts";
import { afterProcessGone, isActive, JobStore, JOB_ID, publicJob, readBootId, type JobRecord } from "./jobs.ts";
import { CONTAINER_NAME } from "./parse.ts";
import { describeAll, planContainer } from "./plan.ts";
import { readCache } from "./tasks.ts";
import { COMPONENTS, WARNINGS, type ComponentId, type JobKind, type ServerUpdates, type Warning } from "./types.ts";

// HTTP over a Unix socket. The routes below are everything the service can do.

const MAX_BODY = 4 * 1024;
const MAIN = path.join(import.meta.dirname, "main.ts");
const unitName = (id: string) => `nexus-host-job-${id}`;

class HttpError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error));
    this.status = status;
    this.body = body;
  }
}
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): never => {
  throw new HttpError(status, { error, ...extra });
};

export class HostService {
  private readonly config: Config;
  private readonly store: JobStore;
  private readonly useSystemd: boolean;
  /** Jobs whose process is being started right now: not running yet, but not lost either. */
  private readonly launching = new Set<string>();
  private looking: Promise<JobRecord | null> | null = null;

  constructor(config: Config) {
    this.config = config;
    this.store = new JobStore(config.stateDir);
    this.useSystemd = config.jobRunner === "systemd" || (config.jobRunner === "auto" && isRoot() && existsSync("/run/systemd/system"));
  }

  // -------------------------------------------------------------- jobs

  private async alive(job: JobRecord): Promise<boolean> {
    if (this.launching.has(job.id)) return true;
    if (this.useSystemd) {
      const { stdout } = await run("systemctl", ["show", "--property=ActiveState", "--value", `${unitName(job.id)}.service`]);
      if (["active", "activating", "deactivating", "reloading"].includes(stdout.trim())) return true;
      // While the machine goes down its units stop one by one. That is for the next start to judge.
      return (await run("systemctl", ["is-system-running"])).stdout.trim() === "stopping";
    }
    if (job.pid === null) return false;
    try {
      // The id is on the command line, so a reused process number is not mistaken for the job.
      return readFileSync(`/proc/${job.pid}/cmdline`, "utf8").includes(job.id);
    } catch {
      return false;
    }
  }

  /** Starts the job as its own unit, outside this service's process group and lifetime. */
  private async launch(job: JobRecord): Promise<void> {
    this.launching.add(job.id);
    try {
      const args = [MAIN, "run-job", job.id];
      if (this.useSystemd) {
        // A recovery reuses the name: a unit that failed earlier would be in the way.
        await run("systemctl", ["reset-failed", `${unitName(job.id)}.service`]);
        await must("systemd-run", ["--collect", "--quiet", `--unit=${unitName(job.id)}`, "--property=Type=exec", `--setenv=NEXUS_HOST_CONFIG=${configPath()}`, `--setenv=HOME=${baseEnv().HOME}`, "--", process.execPath, ...args]);
      } else {
        const child = spawn(process.execPath, args, { detached: true, stdio: "ignore", env: { ...baseEnv(), NEXUS_HOST_CONFIG: configPath() } });
        await new Promise<void>((resolve, reject) => child.once("spawn", resolve).once("error", reject));
        child.unref();
        // The process waits for its number to be here (main.ts), so both never write at once.
        this.store.save({ ...job, pid: child.pid ?? null });
      }
    } catch (error) {
      console.error("[nexus-host] a job could not be started:", error);
      this.store.finish(job, "failed", "command_failed");
      return fail(500, "internal_error");
    } finally {
      this.launching.delete(job.id);
    }
  }

  /** The running job, after sorting out one whose process is gone (crash, reboot). */
  activeJob(): Promise<JobRecord | null> {
    // One look at a time: two requests at once must not both start a recovery.
    this.looking ??= this.findActiveJob().finally(() => (this.looking = null));
    return this.looking;
  }

  private async findActiveJob(): Promise<JobRecord | null> {
    const seen = this.store.holder();
    if (!seen || !isActive(seen) || (await this.alive(seen))) return seen && isActive(seen) ? seen : null;
    // Read again: it may have finished between the two looks.
    const job = this.store.get(seen.id);
    if (!job || !isActive(job)) return null;
    const result = afterProcessGone(job, readBootId());
    if (result === "interrupted" && existsSync(path.join(this.store.folder(job.id), "undo.json")) && !job.recovering) {
      console.log(`[nexus-host] job ${job.id} was cut off; undoing it`);
      Object.assign(job, { recovering: true, step: "rolling_back", pid: null });
      this.store.save(job);
      await this.launch(job);
      return this.store.get(job.id);
    }
    console.log(`[nexus-host] job ${job.id} (${job.kind}): ${result}`);
    this.store.finish(job, result, job.recovering ? "rollback_failed" : null);
    return null;
  }

  private async start(kind: JobKind, target: string | null, options: { acceptWarnings?: Warning[]; items?: string[] } = {}) {
    await this.activeJob();
    const created = this.store.create(kind, target, options);
    if ("busy" in created) return fail(409, "busy", { jobId: created.busy });
    console.log(`[nexus-host] job ${created.job.id}: ${kind}${target ? ` ${target}` : ""}`);
    await this.launch(created.job);
    return { jobId: created.job.id };
  }

  /** At start and every hour: tidy up lost jobs, and look for updates once a day. */
  async tick(): Promise<void> {
    if (await this.activeJob()) return;
    const checkedAt = readCache(this.config).checkedAt;
    const lastTry = this.store.list().find((j) => j.kind === "check")?.startedAt;
    const age = Date.now() - Math.max(checkedAt ? Date.parse(checkedAt) : 0, lastTry ? Date.parse(lastTry) : 0);
    if (age >= this.config.checkIntervalHours * 3_600_000) await this.start("check", null);
  }

  // -------------------------------------------------------------- routes

  private async updates(): Promise<ServerUpdates> {
    const cache = readCache(this.config);
    const active = await this.activeJob();
    return {
      host: { available: true, version: VERSION, dryRun: this.config.dryRunHost },
      checkedAt: cache.checkedAt,
      // While Docker itself restarts the list is empty; the job on screen says why.
      containers: await describeAll(this.config, cache.images).catch(() => []),
      components: cache.components,
      debian: cache.debian && hasApt() ? { ...cache.debian, rebootRequired: rebootRequired() } : cache.debian,
      activeJob: active && publicJob(active),
    };
  }

  private async containerPlan(name: string) {
    if (!CONTAINER_NAME.test(name)) return fail(404, "not_found");
    return (await planContainer(this.config, readCache(this.config).images, name)) ?? fail(404, "not_found");
  }

  private async updateContainer(name: string, body: unknown) {
    const accept = acceptedWarnings(body);
    const { container } = (await this.containerPlan(name)).plan;
    if (container.blocked) return fail(409, "blocked", { reason: container.blocked });
    if (container.status === "current") return fail(409, "up_to_date");
    if (container.warnings.some((w) => !accept.includes(w))) return fail(409, "warnings_not_accepted", { warnings: container.warnings });
    return this.start("container_update", container.name, { acceptWarnings: accept });
  }

  private async updateAll() {
    const all = await describeAll(this.config, readCache(this.config).images);
    const items = all.filter((c) => c.status === "available" && c.blocked === null && c.warnings.length === 0).map((c) => c.name);
    if (items.length === 0) return fail(409, "up_to_date");
    return this.start("container_update_all", null, { items });
  }

  private async updateComponent(id: ComponentId) {
    const known = readCache(this.config).components.find((c) => c.id === id);
    if (known && !known.installed) return fail(404, "not_found");
    if (known?.blocked) return fail(409, "blocked", { reason: known.blocked });
    if (known?.status === "current") return fail(409, "up_to_date");
    return this.start("component_update", id);
  }

  private async upgradeDebian() {
    const debian = readCache(this.config).debian;
    if (debian?.blocked) return fail(409, "blocked", { reason: debian.blocked });
    if (debian && debian.packages.length === 0) return fail(409, "up_to_date");
    if (!hasApt()) return fail(404, "not_found");
    return this.start("debian_upgrade", null);
  }

  private async job(id: string, after: string | null) {
    if (!JOB_ID.test(id)) return fail(404, "not_found");
    if (after !== null && !/^\d{1,15}$/.test(after)) return fail(400, "invalid_query");
    await this.activeJob();
    const job = this.store.get(id) ?? fail(404, "not_found");
    return { job: publicJob(job), ...this.store.readLog(id, Number(after ?? 0)) };
  }

  private async route(method: string, parts: string[], query: URLSearchParams, body: unknown): Promise<{ status: number; body: unknown }> {
    const [area, a, b] = parts;
    const key = `${method} ${area}/${parts.length}`;
    if (key === "GET updates/1") return { status: 200, body: await this.updates() };
    if (key === "GET jobs/1") {
      await this.activeJob();
      return { status: 200, body: { jobs: this.store.list(20).map(publicJob) } };
    }
    if (key === "GET jobs/2") return { status: 200, body: await this.job(a!, query.get("after")) };
    if (key === "POST updates/2" && a === "check") return { status: 202, body: await this.start("check", null) };
    if (key === "POST updates/2" && a === "all") return { status: 202, body: await this.updateAll() };
    if (key === "POST updates/2" && a === "debian") return { status: 202, body: await this.upgradeDebian() };
    if (key === "GET updates/3" && a === "containers") return { status: 200, body: (await this.containerPlan(b!)).plan };
    if (key === "POST updates/3" && a === "containers") return { status: 202, body: await this.updateContainer(b!, body) };
    if (key === "POST updates/3" && a === "components" && COMPONENTS.includes(b as ComponentId)) return { status: 202, body: await this.updateComponent(b as ComponentId) };
    if (key === "POST power/2" && (a === "reboot" || a === "shutdown")) return { status: 202, body: await this.start(a, null) };
    return fail(404, "not_found");
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let answer: { status: number; body: unknown };
    try {
      const url = new URL(request.url ?? "/", "http://host");
      const parts = url.pathname.split("/").slice(1).map((part) => decode(part));
      const body = request.method === "POST" ? await readBody(request) : undefined;
      answer = await this.route(request.method ?? "", parts, url.searchParams, body);
    } catch (error) {
      if (error instanceof HttpError) answer = { status: error.status, body: error.body };
      else {
        console.error(`[nexus-host] ${request.method} failed:`, error);
        answer = { status: 500, body: { error: "internal_error" } };
      }
    }
    const text = JSON.stringify(answer.body);
    response.writeHead(answer.status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), Connection: "close" });
    response.end(text);
  }

  async listen(): Promise<Server> {
    const { socketPath, socketGid } = this.config;
    mkdirSync(path.dirname(socketPath), { recursive: true });
    rmSync(socketPath, { force: true });
    const server = createServer((request, response) => void this.handle(request, response));
    server.requestTimeout = 15_000;
    server.maxConnections = 50;
    // Created closed to everyone else; opened to the panel's group only after the owner is set.
    const mask = process.umask(0o177);
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socketPath, resolve));
    process.umask(mask);
    if (socketGid !== null) chownSync(socketPath, process.getuid!(), socketGid);
    chmodSync(socketPath, 0o660);
    return server;
  }
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return fail(404, "not_found");
  }
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) fail(413, "too_large");
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return fail(400, "invalid_body");
  }
}

/** Exactly {"acceptWarnings": [known warnings]}. */
export function acceptedWarnings(body: unknown): Warning[] {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(400, "invalid_body");
  const list = (body as { acceptWarnings?: unknown }).acceptWarnings;
  if (Object.keys(body).length !== 1 || !Array.isArray(list) || list.length > 10 || !list.every((w) => WARNINGS.includes(w as Warning))) return fail(400, "invalid_body");
  return list as Warning[];
}
