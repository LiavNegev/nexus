import http from "node:http";
import type { ClaimedJob, ContainerUpdateOptions } from "@panel/core/apps/store";
import { CONTAINER_JOB_PREFIX } from "@panel/core/apps/store";
import { pullParams, recreateSpec, type ImageDefaults, type InspectedContainer } from "@panel/core/container-recreate";
import { config } from "./config";

/**
 * "Update" on the Server page: pull the newer image for the container's own tag and recreate the
 * container with its existing configuration. The old container is kept (renamed, stopped) until
 * the new one is up; if anything fails the new one is removed and the old one comes back.
 *
 * Talks to the Docker Engine API on the socket directly: recreating from `docker inspect` needs
 * the API's JSON, which the CLI does not take.
 */

const SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";
/** How long the new container must stay up before it counts as started. */
const SETTLE_MS = 15_000;
/** How long a health check may take to turn healthy. */
const HEALTH_WAIT_MS = 120_000;

interface Log {
  line(text: string): void;
}

class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function engine(method: string, path: string, body?: unknown, onData?: (chunk: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      { socketPath: SOCKET, method, path, headers: { Host: "docker", ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}) } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
          onData?.(chunk);
        });
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          if (status >= 400) {
            let message = text;
            try {
              message = (JSON.parse(text) as { message?: string }).message ?? text;
            } catch {
              // not JSON
            }
            reject(new EngineError(`${method} ${path.split("?")[0]}: ${message.trim().slice(0, 300)}`, status));
          } else resolve(text);
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(15 * 60 * 1000, () => req.destroy(new Error("Docker did not answer in time")));
    req.end(payload);
  });
}

const json = async <T>(method: string, path: string, body?: unknown) => JSON.parse(await engine(method, path, body)) as T;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const q = encodeURIComponent;

async function pull(image: string, log: Log): Promise<void> {
  const params = pullParams(image);
  if (!params) throw new Error(`${image} is pinned to a digest; there is nothing newer to pull for it`);
  let pending = "";
  let failure: string | null = null;
  const seen = new Set<string>();
  // The pull answers 200 and reports errors inside its JSON progress stream.
  await engine("POST", `/images/create?fromImage=${q(params.fromImage)}&tag=${q(params.tag)}`, undefined, (chunk) => {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop() ?? "";
    for (const raw of lines) {
      if (!raw.trim()) continue;
      try {
        const event = JSON.parse(raw) as { status?: string; error?: string; id?: string };
        if (event.error) failure = event.error;
        // Layer progress is noise in a log; the summary lines are what matter.
        else if (event.status && !event.id && !seen.has(event.status)) {
          seen.add(event.status);
          log.line(`  ${event.status}`);
        }
      } catch {
        // partial line
      }
    }
  });
  if (failure) throw new Error(`pull failed: ${failure}`);
}

/** Waits until the new container is clearly up: running for a while, and healthy if it has a health check. */
async function waitUntilUp(id: string, log: Log): Promise<void> {
  const deadline = Date.now() + SETTLE_MS;
  while (Date.now() < deadline) {
    const state = (await json<InspectedContainer & { State: { Status: string; ExitCode: number; Health?: { Status: string } } }>("GET", `/containers/${id}/json`)).State;
    if (state.Status === "exited" || state.Status === "dead") throw new Error(`the new container stopped right away (exit code ${state.ExitCode})`);
    if (state.Status === "restarting") throw new Error("the new container keeps restarting");
    await sleep(1000);
  }
  const health = async () => (await json<{ State: { Health?: { Status: string } } }>("GET", `/containers/${id}/json`)).State.Health?.Status;
  if (!(await health())) return;
  log.line("Waiting for the health check…");
  const healthDeadline = Date.now() + HEALTH_WAIT_MS;
  while (Date.now() < healthDeadline) {
    const status = await health();
    if (status === "healthy") return log.line("  healthy");
    if (status === "unhealthy") throw new Error("the new container's health check failed");
    await sleep(2000);
  }
  log.line("  still starting; it is running, so the update is kept");
}

export const isContainerJob = (job: Pick<ClaimedJob, "appId">) => job.appId.startsWith(CONTAINER_JOB_PREFIX);
export const containerNameOf = (job: Pick<ClaimedJob, "appId">) => job.appId.slice(CONTAINER_JOB_PREFIX.length);

export async function updateContainer(job: ClaimedJob, log: Log): Promise<string> {
  const name = containerNameOf(job);
  const options = job.options as Partial<ContainerUpdateOptions>;
  if (!options.containerId || !options.image) throw new Error("the job is missing the container and image it was confirmed for");

  let current: InspectedContainer;
  try {
    current = await json<InspectedContainer>("GET", `/containers/${q(name)}/json`);
  } catch (error) {
    if (error instanceof EngineError && error.status === 404) throw new Error(`there is no container named ${name} any more`);
    throw error;
  }
  // Only what the person confirmed: the same container, the same image reference.
  if (current.Id !== options.containerId) throw new Error(`${name} was recreated since the update was confirmed; look at it again`);
  if (current.Config.Image !== options.image) throw new Error(`${name} now uses ${current.Config.Image}, not ${options.image}`);
  if (current.Config.Labels?.["com.docker.compose.project"] === config.panelProject) throw new Error(`${name} is part of the panel itself and is not updated from here`);
  // A container that runs inside this one's network would lose it when this one is replaced.
  const all = await json<{ Id: string; Names: string[]; HostConfig?: { NetworkMode?: string } }[]>("GET", "/containers/json?all=true");
  const dependants = all.filter((c) => c.HostConfig?.NetworkMode === `container:${current.Id}`).map((c) => c.Names[0]?.replace(/^\//, ""));
  if (dependants.length > 0) throw new Error(`${dependants.join(", ")} use ${name}'s network; update that stack with Compose instead`);

  log.line(`Pulling ${options.image}…`);
  await pull(options.image, log);
  const pulled = await json<{ Id: string }>("GET", `/images/${q(options.image)}/json`);
  if (pulled.Id === current.Image) return `${name} already runs the newest ${options.image}`;
  log.line(`New image ${pulled.Id.slice(7, 19)} (was ${current.Image.slice(7, 19)})`);

  const oldImage = await json<{ Config?: ImageDefaults }>("GET", `/images/${current.Image}/json`);
  const spec = recreateSpec(current, oldImage.Config ?? {}, pulled.Id);
  const wasRunning = current.State?.Running === true;
  const parked = `${name}-nexus-old-${Date.now()}`;

  log.line(`Keeping the old container as ${parked} until the new one is up`);
  await engine("POST", `/containers/${current.Id}/rename?name=${q(parked)}`);
  let created: string | null = null;
  try {
    if (wasRunning) {
      log.line("Stopping the old container…");
      await engine("POST", `/containers/${current.Id}/stop`);
    }
    log.line("Creating the new container with the same settings…");
    created = (await json<{ Id: string }>("POST", `/containers/create?name=${q(spec.name)}`, spec.body)).Id;
    for (const network of spec.extraNetworks) {
      await engine("POST", `/networks/${q(network.name)}/connect`, { Container: created, EndpointConfig: network.endpoint });
    }
    if (wasRunning) {
      log.line("Starting it…");
      await engine("POST", `/containers/${created}/start`);
      await waitUntilUp(created, log);
    } else {
      log.line("It was stopped before, so it stays stopped");
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    log.line(`✗ ${reason}`);
    log.line("Restoring the old container…");
    try {
      // v=false: the anonymous volumes belong to the old container again.
      if (created) await engine("DELETE", `/containers/${created}?force=true&v=false`);
      await engine("POST", `/containers/${current.Id}/rename?name=${q(name)}`);
      if (wasRunning) await engine("POST", `/containers/${current.Id}/start`);
    } catch (restoreError) {
      throw new Error(`${reason}; restoring the old container also failed (${restoreError instanceof Error ? restoreError.message : String(restoreError)}): it is ${parked} on the server`);
    }
    throw new Error(`${reason}; the old container was restored${wasRunning ? " and is running again" : ""}`);
  }

  try {
    await engine("DELETE", `/containers/${current.Id}?v=false`);
  } catch (error) {
    log.line(`The old container ${parked} could not be removed (${error instanceof Error ? error.message : String(error)}); remove it by hand`);
  }
  return `${name} updated to the newest ${options.image}`;
}
