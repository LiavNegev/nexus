import { isMediaPath, JOINABLE_NETWORKS, LABEL_APP, type ComposeFile, type ComposeService } from "./render";

/**
 * The agent's last check before `docker compose up`: the model Compose resolved
 * (`docker compose config --format json`) must be exactly the file we rendered,
 * and nothing in it may reach outside the app's own folder. An allow-list: any key
 * we do not know (privileged, cap_add, devices, pid, network_mode, extends, ...) fails.
 * network_mode stays refused for good: a container on the host network reaches every
 * bridge, the panel's internal Docker-proxy and database networks included.
 * Returns the problems found; empty means safe to start.
 */

const TOP_KEYS = new Set(["name", "services", "networks"]);
const SERVICE_KEYS = new Set([
  "image",
  "container_name",
  "restart",
  "labels",
  "environment",
  "volumes",
  "ports",
  "user",
  "command",
  "entrypoint",
  "depends_on",
  "healthcheck",
  "networks",
]);
const VOLUME_KEYS = new Set(["type", "source", "target", "read_only", "bind"]);
const PORT_KEYS = new Set(["mode", "target", "published", "protocol"]);
const DEPENDS_KEYS = new Set(["condition", "required", "restart"]);
const HEALTH_KEYS = new Set(["test", "interval", "timeout", "retries", "start_period"]);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Maps compared regardless of key order: Compose prints them sorted, the catalog does not. */
const sameMap = (a: unknown, b: unknown) => same(sortKeys(a), sortKeys(b));
const sortKeys = (value: unknown): unknown =>
  isObject(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value;
const unknownKeys = (value: Json, allowed: Set<string>) => Object.keys(value).filter((key) => !allowed.has(key));

export function checkResolvedCompose(resolved: unknown, expected: ComposeFile, appDir: string): string[] {
  const problems: string[] = [];
  if (!isObject(resolved)) return ["not a compose model"];

  for (const key of unknownKeys(resolved, TOP_KEYS)) problems.push(`top-level key not allowed: ${key}`);
  if (resolved.name !== expected.name) problems.push(`project name ${String(resolved.name)} is not ${expected.name}`);
  problems.push(...checkNetworks(resolved.networks, expected));

  const services = resolved.services;
  if (!isObject(services)) return [...problems, "no services"];
  const names = Object.keys(services).sort();
  const expectedNames = Object.keys(expected.services).sort();
  if (!same(names, expectedNames)) problems.push(`services ${names.join(",")} are not ${expectedNames.join(",")}`);

  for (const name of expectedNames) {
    const got = services[name];
    if (!isObject(got)) continue;
    problems.push(...checkService(got, expected.services[name]!, appDir).map((problem) => `${name}: ${problem}`));
  }
  return problems;
}

/** The project's own default network, plus the other stacks' networks the file joins (external only). */
function checkNetworks(networks: unknown, expected: ComposeFile): string[] {
  const project = expected.name;
  if (networks === undefined) return [];
  if (!isObject(networks)) return ["networks is not an object"];
  const joined = expected.networks ?? {};
  const problems = unknownKeys(networks, new Set(["default", ...Object.keys(joined)])).map((key) => `network not allowed: ${key}`);
  for (const [key, want] of Object.entries(joined)) {
    const got = networks[key];
    if (got === undefined) continue;
    if (!isObject(got)) {
      problems.push(`network ${key} is not an object`);
      continue;
    }
    for (const field of unknownKeys(got, new Set(["name", "external", "ipam"]))) problems.push(`network ${key} key not allowed: ${field}`);
    if (got.external !== true) problems.push(`network ${key} is not external`);
    if (got.name !== want.name || !JOINABLE_NETWORKS.includes(want.name)) problems.push(`network ${key} is ${String(got.name)}`);
    if (got.ipam !== undefined && !same(got.ipam, {})) problems.push(`network ${key} has custom ipam`);
  }
  const network = networks.default;
  if (network !== undefined && network !== null) {
    if (!isObject(network)) return [...problems, "default network is not an object"];
    for (const key of unknownKeys(network, new Set(["name", "ipam"]))) problems.push(`default network key not allowed: ${key}`);
    if (network.name !== undefined && network.name !== `${project}_default`) problems.push(`default network renamed to ${String(network.name)}`);
    if (network.ipam !== undefined && !same(network.ipam, {})) problems.push("custom ipam");
  }
  return problems;
}

function checkService(got: Json, want: ComposeService, appDir: string): string[] {
  const problems = unknownKeys(got, SERVICE_KEYS).map((key) => `key not allowed: ${key}`);

  if (got.image !== want.image) problems.push(`image ${String(got.image)} is not ${want.image}`);
  if (got.container_name !== want.container_name) problems.push(`container name ${String(got.container_name)} is not ${want.container_name}`);
  if (got.restart !== want.restart) problems.push(`restart ${String(got.restart)}`);
  if (got.entrypoint !== undefined && got.entrypoint !== null) problems.push("entrypoint override");
  if (!same(got.command ?? null, want.command ?? null)) problems.push("command differs");
  if ((got.user ?? null) !== (want.user ?? null)) problems.push("user differs");
  if (!sameMap(got.environment ?? {}, want.environment ?? {})) problems.push("environment differs");
  if (!isObject(got.labels) || got.labels[LABEL_APP] !== want.labels[LABEL_APP] || !sameMap(got.labels, want.labels)) problems.push("labels differ");
  // Compose prints a network's settings as null or {}: both mean none.
  const wantNetworks = want.networks ?? { default: null };
  const gotNetworks = isObject(got.networks)
    ? Object.fromEntries(Object.entries(got.networks).map(([key, value]) => [key, isObject(value) && Object.keys(value).length === 0 ? null : value]))
    : got.networks;
  if (gotNetworks !== undefined && !sameMap(gotNetworks, wantNetworks)) problems.push("service networks differ");

  problems.push(...checkVolumes(got.volumes, want, appDir));
  problems.push(...checkPorts(got.ports, want));
  problems.push(...checkDependsOn(got.depends_on, want));
  problems.push(...checkHealthcheck(got.healthcheck, want));
  return problems;
}

function checkVolumes(volumes: unknown, want: ComposeService, appDir: string): string[] {
  if (volumes === undefined) return want.volumes ? ["volumes missing"] : [];
  if (!Array.isArray(volumes)) return ["volumes is not a list"];
  const problems: string[] = [];
  const normalized: string[] = [];
  for (const volume of volumes) {
    if (!isObject(volume)) {
      problems.push("volume is not an object");
      continue;
    }
    for (const key of unknownKeys(volume, VOLUME_KEYS)) problems.push(`volume key not allowed: ${key}`);
    if (volume.type !== "bind") problems.push(`volume type ${String(volume.type)}`);
    const source = typeof volume.source === "string" ? volume.source : "";
    if (!isInside(source, `${appDir}/data`) && !isMediaPath(source)) problems.push(`host path not allowed: ${source}`);
    if (source.includes("docker.sock")) problems.push("docker socket mount");
    if (volume.bind !== undefined && !(isObject(volume.bind) && unknownKeys(volume.bind, new Set(["create_host_path"])).length === 0)) problems.push("bind options not allowed");
    normalized.push(JSON.stringify([source, volume.target, volume.read_only === true]));
  }
  const expected = (want.volumes ?? []).map((volume) => JSON.stringify([volume.source, volume.target, volume.read_only === true]));
  if (!same([...normalized].sort(), [...expected].sort())) problems.push("volumes differ from the catalog");
  return problems;
}

function checkPorts(ports: unknown, want: ComposeService): string[] {
  if (ports === undefined) return want.ports ? ["ports missing"] : [];
  if (!Array.isArray(ports)) return ["ports is not a list"];
  const problems: string[] = [];
  const normalized: string[] = [];
  for (const port of ports) {
    if (!isObject(port)) {
      problems.push("port is not an object");
      continue;
    }
    for (const key of unknownKeys(port, PORT_KEYS)) problems.push(`port key not allowed: ${key}`);
    if (port.mode !== undefined && port.mode !== "ingress") problems.push(`port mode ${String(port.mode)}`);
    normalized.push(JSON.stringify([Number(port.target), String(port.published), port.protocol ?? "tcp"]));
  }
  const expected = (want.ports ?? []).map((port) => JSON.stringify([port.target, port.published, port.protocol]));
  if (!same([...normalized].sort(), [...expected].sort())) problems.push("ports differ from the catalog");
  return problems;
}

function checkDependsOn(dependsOn: unknown, want: ComposeService): string[] {
  if (dependsOn === undefined) return want.depends_on ? ["depends_on missing"] : [];
  if (!isObject(dependsOn)) return ["depends_on is not an object"];
  const problems: string[] = [];
  if (!same(Object.keys(dependsOn).sort(), Object.keys(want.depends_on ?? {}).sort())) problems.push("depends_on differs");
  for (const [dep, value] of Object.entries(dependsOn)) {
    if (!isObject(value)) continue;
    for (const key of unknownKeys(value, DEPENDS_KEYS)) problems.push(`depends_on key not allowed: ${key}`);
    if (value.condition !== want.depends_on?.[dep]?.condition) problems.push(`depends_on ${dep} condition differs`);
  }
  return problems;
}

function checkHealthcheck(healthcheck: unknown, want: ComposeService): string[] {
  if (healthcheck === undefined) return want.healthcheck ? ["healthcheck missing"] : [];
  if (!isObject(healthcheck)) return ["healthcheck is not an object"];
  const problems = unknownKeys(healthcheck, HEALTH_KEYS).map((key) => `healthcheck key not allowed: ${key}`);
  if (!same(healthcheck.test, want.healthcheck?.test)) problems.push("healthcheck test differs");
  return problems;
}

/** True when `path` is `base` or inside it, after resolving "." and ".." segments. */
export function isInside(path: string, base: string): boolean {
  if (!path.startsWith("/") || !base.startsWith("/")) return false;
  const resolved = normalizePosix(path);
  const root = normalizePosix(base);
  return resolved === root || resolved.startsWith(`${root}/`);
}

function normalizePosix(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}
