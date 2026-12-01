import type { AppDefinition, RenderContext } from "./types";

// Turns a catalog app into a Compose file. It builds plain objects and the agent
// writes them as JSON (valid YAML), so no value can ever become YAML syntax, and
// every "$" is doubled so Compose never interpolates anything.

export const APP_ID = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const SERVICE_NAME = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const DATA_DIR = /^[a-z0-9][a-z0-9._-]{0,40}$/;
const ENV_KEY = /^[A-Z_][A-Z0-9_]{0,63}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface ComposeVolume {
  type: "bind";
  source: string;
  target: string;
  read_only?: true;
  /** Only the app's own data folders are created when missing; media folders must already exist. */
  bind?: { create_host_path: true };
}

export interface ComposePort {
  target: number;
  published: string;
  protocol: "tcp" | "udp";
}

export interface ComposeService {
  image: string;
  container_name: string;
  restart: "unless-stopped";
  labels: Record<string, string>;
  environment?: Record<string, string>;
  volumes?: ComposeVolume[];
  ports?: ComposePort[];
  user?: string;
  command?: string[];
  depends_on?: Record<string, { condition: "service_started" | "service_healthy" }>;
  healthcheck?: { test: string[]; interval?: string; timeout?: string; retries?: number; start_period?: string };
  /** Set only when the service joins another stack's network; null means default settings. */
  networks?: Record<string, null>;
}

export interface ComposeFile {
  name: string;
  services: Record<string, ComposeService>;
  /** Other stacks' networks, always external: the app never creates or changes them. */
  networks?: Record<string, { name: string; external: true }>;
}

/**
 * The only networks of other stacks an app may join. Never one of the panel's own
 * (its database network above all): those would reach the database.
 */
export const JOINABLE_NETWORKS: readonly string[] = ["arr"];

export interface RenderInput {
  app: AppDefinition;
  ctx: RenderContext;
  /** Compose project, e.g. "home-panel-app-seerr". */
  project: string;
  /** Prepended to container names ("" on the real panel, "t-" on the test stack). */
  containerPrefix: string;
  /** Absolute app folder, e.g. /opt/panel-apps/seerr. */
  appDir: string;
  /** Host port for each of the app's port names. */
  ports: Record<string, number>;
}

export const LABEL_APP = "home-panel.app";

/** Folder of one of the app's data mounts on the host. */
export function dataPath(appDir: string, dir: string): string {
  return `${appDir}/data/${dir}`;
}

export function renderCompose({ app, ctx, project, containerPrefix, appDir, ports }: RenderInput): ComposeFile {
  if (!APP_ID.test(app.id)) throw new Error(`invalid app id ${app.id}`);
  const services: Record<string, ComposeService> = {};
  const joined = new Set<string>();

  for (const [name, spec] of Object.entries(app.services(ctx))) {
    if (!SERVICE_NAME.test(name)) throw new Error(`${app.id}: invalid service name ${name}`);
    const service: ComposeService = {
      image: spec.image,
      container_name: `${containerPrefix}${name === app.id ? app.id : `${app.id}-${name}`}`,
      restart: "unless-stopped",
      labels: { [LABEL_APP]: app.id, "home-panel.managed": "true" },
    };

    if (spec.environment && Object.keys(spec.environment).length > 0) {
      service.environment = {};
      for (const [key, value] of Object.entries(spec.environment)) {
        if (!ENV_KEY.test(key)) throw new Error(`${app.id}: invalid environment key ${key}`);
        if (CONTROL.test(value)) throw new Error(`${app.id}: control character in ${key}`);
        // A function, not "$$": in a replacement string "$$" means a single "$".
        service.environment[key] = value.replaceAll("$", () => "$$");
      }
    }

    const volumes: ComposeVolume[] = [];
    for (const mount of spec.data ?? []) {
      if (!DATA_DIR.test(mount.dir)) throw new Error(`${app.id}: invalid data folder ${mount.dir}`);
      volumes.push({ type: "bind", source: dataPath(appDir, mount.dir), target: mount.container, bind: { create_host_path: true } });
    }
    for (const mount of spec.media ?? []) {
      if (!isMediaPath(mount.host)) throw new Error(`${app.id}: media folder outside /srv/data: ${mount.host}`);
      // Other containers can write under /srv/data; a root process with a writable media
      // mount could be pointed elsewhere by a planted link. Writable means a non-root user.
      if (!mount.readOnly && !spec.user && !spec.environment?.PUID) throw new Error(`${app.id}: writable media mount for a root service`);
      volumes.push({
        type: "bind",
        source: mount.host,
        target: mount.container,
        ...(mount.readOnly ? { read_only: true as const } : {}),
      });
    }
    if (volumes.length > 0) service.volumes = volumes;

    const networks = (spec.joinNetworks ?? []).filter((network) => {
      if (!JOINABLE_NETWORKS.includes(network)) throw new Error(`${app.id}: network ${network} may not be joined`);
      return ctx.networks.includes(network);
    });
    if (networks.length > 0) {
      service.networks = { default: null };
      for (const network of networks) {
        service.networks[network] = null;
        joined.add(network);
      }
    }

    if (spec.ports && spec.ports.length > 0) {
      service.ports = spec.ports.map((portName) => {
        const def = app.ports.find((port) => port.name === portName);
        const hostPort = ports[portName];
        if (!def || hostPort === undefined) throw new Error(`${app.id}: no host port for ${portName}`);
        return { target: def.container, published: String(hostPort), protocol: def.protocol };
      });
    }

    if (spec.user) service.user = spec.user;
    if (spec.command) service.command = [...spec.command];
    if (spec.dependsOn) {
      service.depends_on = Object.fromEntries(Object.entries(spec.dependsOn).map(([dep, condition]) => [dep, { condition }]));
    }
    if (spec.healthcheck) service.healthcheck = { ...spec.healthcheck, test: [...spec.healthcheck.test] };
    services[name] = service;
  }
  if (!services[app.id]) throw new Error(`${app.id}: no main service named like the app`);
  const file: ComposeFile = { name: project, services };
  if (joined.size > 0) file.networks = Object.fromEntries([...joined].map((network) => [network, { name: network, external: true as const }]));
  return file;
}

/** Media folders must be fixed paths inside /srv/data (e.g. /srv/data, /srv/data/media/music). */
export function isMediaPath(path: string): boolean {
  return /^\/srv\/data[0-9]?(\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*$/.test(path) && !path.split("/").includes("..");
}
