import { appIconFor, type AppIcon } from "./app-icons";

/**
 * Minimal Docker Engine API client. It talks to docker-socket-proxy, which only
 * lets through: listing/inspecting containers, stats, logs, start/stop/restart, and
 * inspecting an image by its id.
 */

const baseUrl = () => process.env.DOCKER_API_URL ?? "http://docker-proxy:2375";

/** Containers of the panel's own stack cannot be controlled from the panel. */
const ownProject = () => process.env.PANEL_COMPOSE_PROJECT ?? "nexus";

export type ContainerState = "running" | "exited" | "restarting" | "paused" | "created" | "removing" | "dead";
export type ContainerHealth = "healthy" | "unhealthy" | "starting";
export type ContainerAction = "start" | "stop" | "restart";

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  /** Id of the image the container was created from (sha256:…). */
  imageId: string;
  /** Docker Compose project, when the container belongs to one. */
  project: string | null;
  state: ContainerState;
  health: ContainerHealth | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number;
  oomKilled: boolean;
  restartCount: number;
  restartPolicy: string;
  ports: string[];
  tty: boolean;
  /** Part of the panel's own stack. */
  protected: boolean;
  /** Logo (or emoji) of the app the container runs. */
  icon: AppIcon;
  /** Store app the container belongs to, when the panel's app store installed it. */
  storeApp: string | null;
}

export class DockerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(baseUrl() + path, init);
  } catch (error) {
    throw new DockerError(`Docker API unreachable: ${String(error)}`, 503);
  }
  // 304 = already started / already stopped, which is fine for actions.
  if (!response.ok && response.status !== 304) {
    const body = await response.text().catch(() => "");
    throw new DockerError(`Docker API ${response.status}: ${body.slice(0, 200)}`, response.status);
  }
  return response;
}

interface RawSummary {
  Id: string;
  Ports?: { IP?: string; PrivatePort: number; PublicPort?: number; Type: string }[];
}

interface RawInspect {
  Id: string;
  Name: string;
  Image: string;
  RestartCount: number;
  Config: { Image: string; Tty: boolean; Labels?: Record<string, string> };
  HostConfig: { RestartPolicy?: { Name?: string } };
  State: {
    Status: ContainerState;
    ExitCode: number;
    OOMKilled: boolean;
    StartedAt: string;
    FinishedAt: string;
    Health?: { Status: ContainerHealth };
  };
}

const ZERO_TIME = "0001-01-01T00:00:00Z";
const time = (value: string) => (value && value !== ZERO_TIME ? value : null);

function formatPorts(ports: RawSummary["Ports"] = []): string[] {
  const published = ports
    .filter((p) => p.PublicPort && (!p.IP || !p.IP.includes(":")))
    .map((p) => `${p.PublicPort}${p.PublicPort === p.PrivatePort ? "" : `→${p.PrivatePort}`}${p.Type === "udp" ? "/udp" : ""}`);
  return [...new Set(published)].sort((a, b) => parseInt(a) - parseInt(b));
}

function toInfo(raw: RawInspect, ports: string[]): ContainerInfo {
  const project = raw.Config.Labels?.["com.docker.compose.project"] ?? null;
  const name = raw.Name.replace(/^\//, "");
  return {
    id: raw.Id,
    name,
    image: raw.Config.Image,
    imageId: raw.Image,
    project,
    state: raw.State.Status,
    health: raw.State.Health?.Status ?? null,
    startedAt: time(raw.State.StartedAt),
    finishedAt: time(raw.State.FinishedAt),
    exitCode: raw.State.ExitCode,
    oomKilled: raw.State.OOMKilled,
    restartCount: raw.RestartCount,
    restartPolicy: raw.HostConfig.RestartPolicy?.Name || "no",
    ports,
    tty: raw.Config.Tty,
    protected: project === ownProject(),
    icon: appIconFor({ image: raw.Config.Image, name, ownPanel: project === ownProject() }),
    storeApp: project?.startsWith(`${ownProject()}-app-`) ? (raw.Config.Labels?.["home-panel.app"] ?? null) : null,
  };
}

async function inspect(idOrName: string): Promise<RawInspect> {
  return (await (await request(`/containers/${encodeURIComponent(idOrName)}/json`)).json()) as RawInspect;
}

/** Every container on the host, running or not, sorted by name. */
export async function listContainers(): Promise<ContainerInfo[]> {
  const summaries = (await (await request("/containers/json?all=true")).json()) as RawSummary[];
  const infos = await Promise.all(
    summaries.map(async (summary) => {
      try {
        return toInfo(await inspect(summary.Id), formatPorts(summary.Ports));
      } catch {
        return null; // removed between the list and the inspect
      }
    }),
  );
  return infos.filter((info) => info !== null).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getContainer(name: string): Promise<ContainerInfo | null> {
  try {
    const raw = await inspect(name);
    const summaries = (await (
      await request(`/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ id: [raw.Id] }))}`)
    ).json()) as RawSummary[];
    return toInfo(raw, formatPorts(summaries[0]?.Ports));
  } catch (error) {
    if (error instanceof DockerError && error.status === 404) return null;
    throw error;
  }
}

const IMAGE_ID = /^sha256:[a-f0-9]{64}$/;

/** The digests a local image was pulled with ("repo@sha256:…"); none for images built here. */
export async function getImageRepoDigests(imageId: string): Promise<string[]> {
  if (!IMAGE_ID.test(imageId)) throw new DockerError(`not an image id: ${imageId}`, 400);
  const raw = (await (await request(`/images/${imageId}/json`)).json()) as { RepoDigests?: string[] | null };
  return raw.RepoDigests ?? [];
}

export async function runContainerAction(id: string, action: ContainerAction): Promise<void> {
  await request(`/containers/${encodeURIComponent(id)}/${action}`, { method: "POST" });
}

/** Cumulative counters; rates are computed from two consecutive readings. */
export interface RawContainerStats {
  cpuTotal: number;
  systemTotal: number;
  onlineCpus: number;
  memUsed: number;
  memLimit: number;
  netRx: number;
  netTx: number;
}

interface RawStats {
  cpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number; online_cpus?: number };
  memory_stats?: { usage?: number; limit?: number; stats?: { inactive_file?: number } };
  networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
}

export async function getContainerStats(id: string): Promise<RawContainerStats> {
  const raw = (await (
    await request(`/containers/${encodeURIComponent(id)}/stats?stream=false&one-shot=true`)
  ).json()) as RawStats;
  const networks = Object.values(raw.networks ?? {});
  return {
    cpuTotal: raw.cpu_stats?.cpu_usage?.total_usage ?? 0,
    systemTotal: raw.cpu_stats?.system_cpu_usage ?? 0,
    onlineCpus: raw.cpu_stats?.online_cpus ?? 1,
    // Same as `docker stats`: page cache that can be reclaimed is not counted.
    memUsed: Math.max(0, (raw.memory_stats?.usage ?? 0) - (raw.memory_stats?.stats?.inactive_file ?? 0)),
    memLimit: raw.memory_stats?.limit ?? 0,
    netRx: networks.reduce((sum, n) => sum + (n.rx_bytes ?? 0), 0),
    netTx: networks.reduce((sum, n) => sum + (n.tx_bytes ?? 0), 0),
  };
}

/**
 * Docker multiplexes stdout and stderr into frames with an 8-byte header
 * (unless the container has a TTY). This strips the headers.
 */
export function demuxDockerStream(): TransformStream<Uint8Array, Uint8Array> {
  let buffer = new Uint8Array(0);
  return new TransformStream({
    transform(chunk, controller) {
      const merged = new Uint8Array(buffer.length + chunk.length);
      merged.set(buffer);
      merged.set(chunk, buffer.length);
      buffer = merged;
      while (buffer.length >= 8) {
        const size = new DataView(buffer.buffer, buffer.byteOffset + 4, 4).getUint32(0);
        if (buffer.length < 8 + size) break;
        controller.enqueue(buffer.slice(8, 8 + size));
        buffer = buffer.slice(8 + size);
      }
    },
  });
}

/** Log output as a byte stream of plain text. With `follow`, stays open until aborted. */
export async function streamContainerLogs(
  container: Pick<ContainerInfo, "id" | "tty">,
  options: { tail: number; follow: boolean; since?: string; signal?: AbortSignal },
): Promise<ReadableStream<Uint8Array>> {
  const query = new URLSearchParams({
    stdout: "true",
    stderr: "true",
    timestamps: "true",
    tail: options.since ? "all" : String(options.tail),
    follow: String(options.follow),
  });
  if (options.since) query.set("since", options.since);
  const response = await request(`/containers/${encodeURIComponent(container.id)}/logs?${query}`, {
    signal: options.signal,
  });
  if (!response.body) return new ReadableStream({ start: (controller) => controller.close() });
  return container.tty ? response.body : response.body.pipeThrough(demuxDockerStream());
}
