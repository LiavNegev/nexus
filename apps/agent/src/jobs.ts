import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { getApp } from "@panel/core/apps/catalog";
import { isValidHostPort, validateFields } from "@panel/core/apps/fields";
import { checkResolvedCompose } from "@panel/core/apps/policy";
import { assignPorts } from "@panel/core/apps/ports";
import { dataPath, renderCompose, type ComposeFile } from "@panel/core/apps/render";
import {
  appendJobLog,
  deleteInstall,
  finishJob,
  getInstall,
  portsOfOtherInstalls,
  replaceJobOptions,
  setInstallStatus,
  type ClaimedJob,
} from "@panel/core/apps/store";
import type { AppDefinition } from "@panel/core/apps/types";
import { createNotification } from "@panel/core/notifications";
import type { Database } from "@panel/db";
import { config } from "./config";
import { containerNameOf, isContainerJob, updateContainer } from "./container-update";
import { docker, dockerOk } from "./docker";
import { appDir, ensureDir, readJsonFile, removeAppDir, writePrivateFile } from "./files";
import { usedPorts } from "./ports";

/** What the agent keeps next to each app so later updates render the same file. */
interface AppState {
  fields: Record<string, string | boolean>;
  ports: Record<string, number>;
  secrets: Record<string, string>;
}

class JobLog {
  private buffer = "";
  private timer: NodeJS.Timeout | null = null;
  constructor(
    private readonly db: Database,
    private readonly jobId: string,
  ) {}
  write(text: string) {
    this.buffer += text;
    this.timer ??= setTimeout(() => void this.flush(), 1000);
  }
  line(text: string) {
    this.write(`${text}\n`);
  }
  async flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const text = this.buffer;
    this.buffer = "";
    await appendJobLog(this.db, this.jobId, text).catch((error: unknown) => console.error("[agent] log write failed:", error));
  }
}

const project = (app: AppDefinition) => `${config.projectPrefix}${app.id}`;
const composePath = (app: AppDefinition) => `${appDir(app.id)}/compose.json`;
const statePath = (app: AppDefinition) => `${appDir(app.id)}/state.json`;
const compose = (app: AppDefinition, ...args: string[]) => ["compose", "--progress", "plain", "-p", project(app), "-f", composePath(app), ...args];

const contextOf = (state: AppState, networks: readonly string[] = []) => ({
  fields: state.fields,
  secrets: state.secrets,
  tz: config.tz,
  mediaUid: config.mediaUid,
  mediaGid: config.mediaGid,
  networks,
});

/** Names of the Docker networks on the server, for apps that join another stack's network. */
async function existingNetworks(): Promise<string[]> {
  return (await dockerOk(["network", "ls", "--format", "{{.Name}}"])).stdout.split("\n").filter(Boolean);
}

/** Says which wanted networks were joined and which were missing (that stack is not up). */
function logNetworks(app: AppDefinition, state: AppState, file: ComposeFile, log: JobLog): void {
  const wanted = new Set(Object.values(app.services(contextOf(state))).flatMap((spec) => spec.joinNetworks ?? []));
  for (const network of wanted) {
    log.line(file.networks?.[network] ? `Joining the ${network} network` : `The ${network} network does not exist now; running without it (update the app once it is back)`);
  }
}

function render(app: AppDefinition, state: AppState, networks: readonly string[]): ComposeFile {
  return renderCompose({
    app,
    ctx: contextOf(state, networks),
    project: project(app),
    containerPrefix: config.containerPrefix,
    appDir: appDir(app.id),
    ports: state.ports,
  });
}

/**
 * Creates the data folders (with their owners), writes the compose file, then lets
 * Compose resolve it and checks the result before anything runs.
 */
async function writeAndVerify(app: AppDefinition, state: AppState, file: ComposeFile, log: JobLog): Promise<void> {
  for (const spec of Object.values(app.services(contextOf(state)))) {
    for (const mount of spec.data ?? []) await ensureDir(dataPath(appDir(app.id), mount.dir), mount.owner);
  }
  await writePrivateFile(composePath(app), JSON.stringify(file, null, 2));
  const resolved = await dockerOk(["compose", "-p", project(app), "-f", composePath(app), "config", "--format", "json"]);
  const problems = checkResolvedCompose(JSON.parse(resolved.stdout), file, appDir(app.id));
  if (problems.length > 0) throw new Error(`the compose file failed the safety check: ${problems.join("; ")}`);
  log.line("✓ safety check passed");
}

/** Containers with our names that belong to someone else would make `up` fail half way. */
async function assertNamesFree(app: AppDefinition, file: ComposeFile): Promise<void> {
  const result = await dockerOk(["ps", "-a", "--format", "{{.Names}}\t{{.Label \"com.docker.compose.project\"}}"]);
  const owners = new Map(result.stdout.split("\n").filter(Boolean).map((line) => line.split("\t") as [string, string]));
  for (const service of Object.values(file.services)) {
    const owner = owners.get(service.container_name);
    if (owner !== undefined && owner !== project(app)) throw new Error(`a container named ${service.container_name} already exists (${owner || "not from Compose"})`);
  }
}

async function install(db: Database, job: ClaimedJob, app: AppDefinition, log: JobLog): Promise<string> {
  const options = job.options as { fields?: unknown; passwords?: unknown; webPort?: unknown };
  const input = { ...(options.fields as object), ...(options.passwords as object) };
  const check = validateFields(app, input);
  if (!check.ok) throw new Error(`invalid fields: ${check.errors.map((e) => `${e.key} ${e.error}`).join(", ")}`);
  const webPort = options.webPort ?? undefined;
  if (webPort !== undefined && webPort !== null && !isValidHostPort(webPort)) throw new Error("invalid port");

  await ensureDir(appDir(app.id));
  // Reinstalling over kept data reuses its secrets, so the app's own database still opens.
  const previous = await readJsonFile<AppState>(statePath(app));
  const secrets: Record<string, string> = { ...(previous?.secrets ?? {}) };
  for (const key of app.secrets ?? []) secrets[key] ??= randomBytes(24).toString("hex");
  Object.assign(secrets, check.passwords);

  // Containers left by an interrupted attempt would hold their ports and push the new ones to +1.
  await docker(["compose", "--project-directory", await mkdtemp("/tmp/compose-"), "-p", project(app), "down", "--remove-orphans"]);
  log.line("Checking which ports are free…");
  const used = await usedPorts(await portsOfOtherInstalls(db, app.id));
  const assigned = assignPorts(app, used, typeof webPort === "number" ? webPort : undefined);
  if (!assigned.ok) throw new Error(`port ${assigned.port} is already in use`);
  log.line(`Ports: ${Object.entries(assigned.ports).map(([name, port]) => `${name}=${port}`).join(", ")}`);

  const state: AppState = { fields: check.fields, ports: assigned.ports, secrets };
  const file = render(app, state, await existingNetworks());
  logNetworks(app, state, file, log);
  await assertNamesFree(app, file);
  await writePrivateFile(statePath(app), JSON.stringify(state, null, 2));
  await writeAndVerify(app, state, file, log);

  log.line("Pulling images and starting…");
  try {
    await dockerOk(compose(app, "up", "-d", "--remove-orphans"), { onOutput: (text) => log.write(text) });
  } catch (error) {
    // Leave no half-started containers behind; the files stay for a retry.
    await docker(compose(app, "down", "--remove-orphans"), { onOutput: (text) => log.write(text) });
    throw error;
  }
  await setInstallStatus(db, app.id, "running", assigned.ports);
  return `installed on port ${assigned.ports.web}`;
}

async function loadState(app: AppDefinition): Promise<AppState> {
  const state = await readJsonFile<AppState>(statePath(app));
  if (!state) throw new Error(`${app.id} has no saved state; reinstall it`);
  return state;
}

/**
 * Brings an installed app's files up to date with the catalog and checks them again:
 * new ports and secrets, defaults for fields added since the install, the networks that
 * exist now. Every start, restart and update goes through it, so nothing runs from an old
 * file that today's policy would refuse.
 */
async function refresh(db: Database, app: AppDefinition, log: JobLog): Promise<AppState> {
  const state = await loadState(app);
  // A catalog change may have added a port; give it one without moving the others.
  const missing = app.ports.filter((port) => state.ports[port.name] === undefined);
  if (missing.length > 0) {
    const used = await usedPorts([...(await portsOfOtherInstalls(db, app.id)), ...Object.values(state.ports)]);
    const assigned = assignPorts({ ...app, ports: missing }, used);
    if (!assigned.ok) throw new Error(`port ${assigned.port} is already in use`);
    Object.assign(state.ports, assigned.ports);
  }
  for (const key of app.secrets ?? []) state.secrets[key] ??= randomBytes(24).toString("hex");
  for (const field of app.fields ?? []) {
    if (field.type !== "password" && state.fields[field.key] === undefined) {
      state.fields[field.key] = field.default;
      log.line(`New setting ${field.key}: ${String(field.default)}`);
    }
  }
  const file = render(app, state, await existingNetworks());
  logNetworks(app, state, file, log);
  await writePrivateFile(statePath(app), JSON.stringify(state, null, 2));
  await writeAndVerify(app, state, file, log);
  return state;
}

async function update(db: Database, app: AppDefinition, log: JobLog): Promise<string> {
  const state = await refresh(db, app, log);
  await dockerOk(compose(app, "pull"), { onOutput: (text) => log.write(text) });
  await dockerOk(compose(app, "up", "-d", "--remove-orphans"), { onOutput: (text) => log.write(text) });
  await setInstallStatus(db, app.id, "running", state.ports);
  return "updated";
}

async function simple(db: Database, app: AppDefinition, action: "start" | "stop" | "restart", log: JobLog): Promise<string> {
  if (action === "stop") {
    await loadState(app);
    await dockerOk(compose(app, "stop"), { onOutput: (text) => log.write(text) });
    await setInstallStatus(db, app.id, "stopped");
    return action;
  }
  // "up -d" rather than "start"/"restart": it also rejoins a network that was recreated.
  const state = await refresh(db, app, log);
  const args = action === "start" ? compose(app, "up", "-d", "--remove-orphans") : compose(app, "up", "-d", "--force-recreate", "--remove-orphans");
  await dockerOk(args, { onOutput: (text) => log.write(text) });
  await setInstallStatus(db, app.id, "running", state.ports);
  return action;
}

async function uninstall(db: Database, job: ClaimedJob, app: AppDefinition, log: JobLog): Promise<string> {
  const deleteData = (job.options as { deleteData?: unknown }).deleteData === true;
  const hasFile = (await readJsonFile<unknown>(composePath(app)).catch(() => null)) !== null;
  // --volumes removes only anonymous volumes images declare; app data is in bind folders.
  // Without our file, point Compose at an empty folder: otherwise it searches upward from
  // the working directory and would load the panel's own docker-compose.yml.
  const empty = await mkdtemp("/tmp/compose-");
  const args = hasFile
    ? compose(app, "down", "--volumes", "--remove-orphans")
    : ["compose", "--project-directory", empty, "-p", project(app), "down", "--volumes", "--remove-orphans"];
  await dockerOk(args, { onOutput: (text) => log.write(text) });
  if (deleteData) {
    log.line(`Deleting ${appDir(app.id)}…`);
    await removeAppDir(app.id);
  } else {
    log.line(`Data kept in ${appDir(app.id)}`);
  }
  await deleteInstall(db, app.id);
  return deleteData ? "uninstalled, data deleted" : "uninstalled, data kept";
}

/** A container update from the Server page (not a store app). Never throws. */
async function runContainerJob(db: Database, job: ClaimedJob): Promise<void> {
  const log = new JobLog(db, job.id);
  const name = containerNameOf(job);
  let error: string | null = null;
  try {
    if (job.action !== "update") throw new Error(`unknown container action ${String(job.action)}`);
    log.line(`▶ update ${name}`);
    log.line(`✓ ${await updateContainer(job, log)}`);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    log.line(`✗ ${error}`);
  }
  await log.flush();
  await finishJob(db, job.id, error);
  await createNotification(db, {
    userId: job.userId,
    module: "server",
    kind: error ? "apps.jobFailed" : "apps.updateDone",
    severity: error ? "warning" : "info",
    params: { name, action: "update" },
    link: `/server/${encodeURIComponent(name)}`,
  }).catch((notifyError: unknown) => console.error("[agent] notification failed:", notifyError));
  console.log(`[agent] update container ${name}: ${error ?? "ok"}`);
}

/** Runs one claimed job to the end and records the outcome. Never throws. */
export async function runJob(db: Database, job: ClaimedJob): Promise<void> {
  if (isContainerJob(job)) return runContainerJob(db, job);
  const log = new JobLog(db, job.id);
  const app = getApp(job.appId);
  let error: string | null = null;
  // Only a real install attempt may mark the app failed: a stray or forged install
  // job must not touch an app that is already installed and running.
  let installAttempt = false;
  try {
    // Passwords leave the database before anything else can fail; this job keeps its in-memory copy.
    if ("passwords" in job.options) {
      const { passwords: _drop, ...rest } = job.options;
      void _drop;
      await replaceJobOptions(db, job.id, rest);
    }
    if (!app) throw new Error(`unknown app ${job.appId}`);
    const record = await getInstall(db, app.id);
    if (!record) throw new Error(`${app.id} is not installed`);
    if (job.action === "install") {
      if (record.status !== "installing") throw new Error(`${app.id} is not waiting to be installed (status ${record.status})`);
      installAttempt = true;
    } else if (record.status === "installing") {
      throw new Error(`${app.id} is still being installed`);
    }
    log.line(`▶ ${job.action} ${app.name}`);
    let summary: string;
    switch (job.action) {
      case "install":
        summary = await install(db, job, app, log);
        break;
      case "update":
        summary = await update(db, app, log);
        break;
      case "start":
      case "stop":
      case "restart":
        summary = await simple(db, app, job.action, log);
        break;
      case "uninstall":
        summary = await uninstall(db, job, app, log);
        break;
      default:
        throw new Error(`unknown action ${String(job.action)}`);
    }
    log.line(`✓ ${summary}`);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    log.line(`✗ ${error}`);
    if (app && installAttempt) await setInstallStatus(db, app.id, "failed").catch(() => undefined);
  }
  await log.flush();
  await finishJob(db, job.id, error);

  const notify = job.action === "install" || job.action === "uninstall" || job.action === "update" || error !== null;
  if (notify) {
    await createNotification(db, {
      userId: job.userId,
      module: "apps",
      kind: error ? "apps.jobFailed" : `apps.${job.action}Done`,
      severity: error ? "warning" : "info",
      params: { name: app?.name ?? job.appId, action: job.action },
      link: app ? `/apps/${app.id}` : "/apps",
    }).catch((notifyError: unknown) => console.error("[agent] notification failed:", notifyError));
  }
  console.log(`[agent] ${job.action} ${job.appId}: ${error ?? "ok"}`);
}
