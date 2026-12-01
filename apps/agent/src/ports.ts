import { parseProcNet, type UsedPorts } from "@panel/core/apps/ports";
import { config } from "./config";
import { docker, dockerOk } from "./docker";

// Which host ports are taken: what the host listens on right now, what every
// container (running or stopped) is set to publish, and what other installed
// apps were given.

const PROBE = [
  "const fs = require('fs');",
  "for (const f of ['tcp', 'tcp6', 'udp', 'udp6']) {",
  "  try { process.stdout.write('##' + f + '\\n' + fs.readFileSync('/proc/net/' + f, 'utf8')); } catch {}",
  "}",
].join("\n");

/**
 * /proc/net inside this container shows only its own network. A throwaway
 * container on the host network, from this same image, with no capabilities and
 * as nobody, reads the host's instead.
 */
async function hostListeners(): Promise<UsedPorts> {
  const result = await dockerOk([
    "run", "--rm", "--network", "host", "--read-only", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--user", "65534:65534",
    "--entrypoint", "node", config.agentImage, "-e", PROBE,
  ], { timeoutMs: 60_000 });
  const used: UsedPorts = { tcp: new Set(), udp: new Set() };
  for (const section of result.stdout.split("##").slice(1)) {
    const newline = section.indexOf("\n");
    const name = section.slice(0, newline);
    const protocol = name.startsWith("udp") ? "udp" : "tcp";
    for (const port of parseProcNet(section.slice(newline + 1), protocol)) used[protocol].add(port);
  }
  return used;
}

/** Host ports in every container's settings, so a stopped container keeps its ports. */
async function containerBindings(): Promise<UsedPorts> {
  const used: UsedPorts = { tcp: new Set(), udp: new Set() };
  const ids = (await dockerOk(["ps", "-aq"])).stdout.split("\n").filter(Boolean);
  if (ids.length === 0) return used;
  const result = await docker(["inspect", "--format", "{{json .HostConfig.PortBindings}}", ...ids]);
  for (const line of result.stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const bindings = JSON.parse(line) as Record<string, { HostPort?: string }[] | null>;
    for (const [key, list] of Object.entries(bindings)) {
      const protocol = key.endsWith("/udp") ? "udp" : "tcp";
      for (const binding of list ?? []) {
        const port = Number(binding.HostPort);
        if (Number.isInteger(port) && port > 0) used[protocol].add(port);
      }
    }
  }
  return used;
}

export async function usedPorts(otherInstalls: number[]): Promise<UsedPorts> {
  const [host, containers] = await Promise.all([hostListeners(), containerBindings()]);
  const used: UsedPorts = { tcp: new Set([...host.tcp, ...containers.tcp]), udp: new Set([...host.udp, ...containers.udp]) };
  for (const port of otherInstalls) {
    used.tcp.add(port);
    used.udp.add(port);
  }
  return used;
}
