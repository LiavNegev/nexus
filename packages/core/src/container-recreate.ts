/**
 * How the app agent recreates a container on a newer image of the same tag (Server page "Update").
 * Pure functions: they turn `docker inspect` output into the body of POST /containers/create.
 *
 * `docker inspect` shows a container's configuration already merged with its image's defaults
 * (environment, command, healthcheck...). Copying that verbatim would pin the OLD image's defaults
 * into the new container (an image's own version variables, for instance). So every value that is
 * identical to the old image's default is left out and the new image supplies its own; what the
 * container set itself (env, volumes, ports, networks, restart policy, labels) is kept.
 */

export interface InspectedContainer {
  Id: string;
  Name: string;
  /** Id of the image the container runs. */
  Image: string;
  Config: Record<string, unknown> & { Image: string; Env?: string[] | null; Labels?: Record<string, string> | null; Hostname?: string };
  HostConfig: Record<string, unknown> & { NetworkMode?: string; Binds?: string[] | null; Mounts?: { Type?: string; Source?: string; Target?: string }[] | null };
  Mounts?: { Type: string; Name?: string; Source?: string; Destination: string; RW?: boolean }[] | null;
  NetworkSettings?: { Networks?: Record<string, Record<string, unknown>> | null } | null;
  State?: { Status?: string; Running?: boolean } | null;
}

export interface ImageDefaults {
  Env?: string[] | null;
  Labels?: Record<string, string> | null;
  [field: string]: unknown;
}

export interface RecreateSpec {
  name: string;
  /** Body for POST /containers/create?name=<name>. */
  body: { HostConfig: Record<string, unknown>; NetworkingConfig?: { EndpointsConfig: Record<string, Record<string, unknown>> } } & Record<string, unknown>;
  /** Further networks to join after creating (the create call takes one reliably). */
  extraNetworks: { name: string; endpoint: Record<string, unknown> }[];
}

/** Settings an image provides by default; dropped when the container's value is the image's. */
const IMAGE_DEFAULT_FIELDS = ["Cmd", "Entrypoint", "WorkingDir", "User", "ExposedPorts", "Volumes", "Healthcheck", "StopSignal", "Shell", "OnBuild", "ArgsEscaped"];
/** Endpoint fields worth carrying over; the rest (addresses, ids) are assigned when it starts. */
const ENDPOINT_FIELDS = ["IPAMConfig", "Links", "Aliases", "DriverOpts", "GwPriority"];

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** "repo/name:tag" → pull parameters for that exact tag ("latest" when none is written). */
export function pullParams(image: string): { fromImage: string; tag: string } | null {
  if (!image || image.includes("@") || image.startsWith("sha256:")) return null;
  const slash = image.lastIndexOf("/");
  const colon = image.lastIndexOf(":");
  // A colon before the last slash belongs to a registry port (localhost:5000/name).
  if (colon > slash) return { fromImage: image.slice(0, colon), tag: image.slice(colon + 1) };
  return { fromImage: image, tag: "latest" };
}

/**
 * Volumes Docker created for the container itself (anonymous: an image VOLUME, or Compose's "- /path").
 * Recreated as they are configured, each would become a new, empty volume; so the new container is
 * pointed at the existing volume by its name, and its data comes along.
 */
function reuseAnonymousVolumes(container: InspectedContainer, hostConfig: Record<string, unknown>): void {
  const volumeAt = new Map((container.Mounts ?? []).filter((m) => m.Type === "volume" && m.Name).map((m) => [m.Destination, m]));
  const binds = container.HostConfig.Binds ?? [];
  const mounts = container.HostConfig.Mounts ?? [];
  // Compose writes anonymous volumes as mounts without a source: name the volume they got.
  if (mounts.length > 0) {
    hostConfig.Mounts = mounts.map((m) => (m.Type === "volume" && !m.Source && m.Target && volumeAt.has(m.Target) ? { ...m, Source: volumeAt.get(m.Target)!.Name } : m));
  }
  const configured = (destination: string) =>
    mounts.some((m) => m.Target === destination) || binds.some((b) => b.split(":")[1] === destination);
  const extra = [...volumeAt.values()]
    .filter((m) => !configured(m.Destination))
    .map((m) => `${m.Name}:${m.Destination}${m.RW === false ? ":ro" : ""}`);
  if (extra.length > 0) hostConfig.Binds = [...binds, ...extra];
}

function cleanEndpoint(endpoint: Record<string, unknown>, shortId: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of ENDPOINT_FIELDS) if (endpoint[field] !== undefined && endpoint[field] !== null) out[field] = endpoint[field];
  // Docker adds the short container id as an alias by itself; the old one would be wrong.
  if (Array.isArray(out.Aliases)) out.Aliases = (out.Aliases as string[]).filter((alias) => alias !== shortId);
  return out;
}

/** `newImageId`: the image just pulled, recorded where Compose expects it. */
export function recreateSpec(container: InspectedContainer, oldImage: ImageDefaults, newImageId: string): RecreateSpec {
  const shortId = container.Id.slice(0, 12);
  const config: Record<string, unknown> = structuredClone(container.Config);

  for (const field of IMAGE_DEFAULT_FIELDS) {
    if (field in config && sameValue(config[field], oldImage[field])) delete config[field];
  }
  const imageEnv = new Set(oldImage.Env ?? []);
  config.Env = (container.Config.Env ?? []).filter((entry) => !imageEnv.has(entry));
  const imageLabels = oldImage.Labels ?? {};
  // Compose's own labels (project, service, config hash) are not the image's, so they stay: Compose still owns the container.
  config.Labels = Object.fromEntries(Object.entries(container.Config.Labels ?? {}).filter(([key, value]) => imageLabels[key] !== value));
  // Compose records the image id it created the container from; with the old id left there, the
  // next `docker compose up` would think the image changed and recreate the container again.
  const labels = config.Labels as Record<string, string>;
  if (labels["com.docker.compose.image"]) labels["com.docker.compose.image"] = newImageId;
  if (container.Config.Hostname === shortId) delete config.Hostname;
  // The same reference, tag included: the update never moves to another tag.
  config.Image = container.Config.Image;

  const hostConfig: Record<string, unknown> = structuredClone(container.HostConfig);
  reuseAnonymousVolumes(container, hostConfig);

  const mode = container.HostConfig.NetworkMode ?? "default";
  const networks = Object.entries(container.NetworkSettings?.Networks ?? {});
  const body: RecreateSpec["body"] = { ...config, HostConfig: hostConfig };
  const extraNetworks: RecreateSpec["extraNetworks"] = [];
  // host / none / another container's network: nothing to attach.
  if (!(mode === "host" || mode === "none" || mode.startsWith("container:")) && networks.length > 0) {
    const primaryName = mode === "default" ? "bridge" : mode;
    const primary = networks.find(([name]) => name === primaryName) ?? networks[0]!;
    body.NetworkingConfig = { EndpointsConfig: { [primary[0]]: cleanEndpoint(primary[1], shortId) } };
    for (const [name, endpoint] of networks) if (name !== primary[0]) extraNetworks.push({ name, endpoint: cleanEndpoint(endpoint, shortId) });
  }
  return { name: container.Name.replace(/^\//, ""), body, extraNetworks };
}
