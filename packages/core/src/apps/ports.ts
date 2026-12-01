import type { AppDefinition } from "./types";

// Choosing host ports for a new app without colliding with anything on the server.

/** Never handed out: SSH, mail, DNS, aaPanel's nginx and panel, the Home Panel, tailscale serve. */
export const RESERVED_PORTS: readonly number[] = [22, 25, 53, 80, 443, 888, 3080, 8443, 22422, 29479];

/** Reserved ports a catalog app may still take as a fixed port: DNS for a DNS server. */
const FIXED_MAY_USE: readonly number[] = [53];

export interface UsedPorts {
  tcp: Set<number>;
  udp: Set<number>;
}

/**
 * Ports in use according to the kernel's /proc/net/{tcp,tcp6,udp,udp6} (read in the
 * host's network namespace). TCP counts only listening sockets; UDP counts every bound socket.
 */
export function parseProcNet(text: string, protocol: "tcp" | "udp"): Set<number> {
  const ports = new Set<number>();
  for (const line of text.split("\n")) {
    const columns = line.trim().split(/\s+/);
    // sl local_address rem_address st ...
    if (columns.length < 4 || !/^\d+:$/.test(columns[0]!)) continue;
    const local = columns[1]!;
    const state = columns[3]!;
    if (protocol === "tcp" && state !== "0A") continue;
    const port = parseInt(local.slice(local.lastIndexOf(":") + 1), 16);
    if (Number.isFinite(port) && port > 0) ports.add(port);
  }
  return ports;
}

export type PortAssignment = { ok: true; ports: Record<string, number> } | { ok: false; port: number };

/**
 * A host port for each of the app's ports: the user's choice for "web" when given
 * (refused if taken), otherwise the catalog default or the next free one above it.
 * A TCP and a UDP port with the same container port get the same host port when possible.
 */
export function assignPorts(app: AppDefinition, used: UsedPorts, webChoice?: number): PortAssignment {
  const taken = { tcp: new Set(used.tcp), udp: new Set(used.udp) };
  const reserved = new Set(RESERVED_PORTS);
  const ports: Record<string, number> = {};
  const byContainerPort = new Map<number, number>();

  // Fixed ports first, so a movable port walking up from its default never lands on one.
  const ordered = [...app.ports.filter((def) => def.fixed), ...app.ports.filter((def) => !def.fixed)];
  for (const def of ordered) {
    const set = taken[def.protocol];
    if (def.fixed) {
      const blocked = set.has(def.default) || (reserved.has(def.default) && !FIXED_MAY_USE.includes(def.default));
      if (blocked || (def.name === "web" && webChoice !== undefined && webChoice !== def.default)) return { ok: false, port: def.default };
      set.add(def.default);
      ports[def.name] = def.default;
      byContainerPort.set(def.container, def.default);
      continue;
    }
    const isTaken = (port: number) => set.has(port) || reserved.has(port);
    const explicit = def.name === "web" && webChoice !== undefined;
    const sibling = byContainerPort.get(def.container);
    let candidate = explicit ? webChoice : (sibling ?? def.default);
    if (isTaken(candidate)) {
      if (explicit) return { ok: false, port: candidate };
      candidate = def.default;
      let tries = 0;
      while (isTaken(candidate) && tries < 500) {
        candidate += 1;
        tries += 1;
      }
      if (isTaken(candidate) || candidate > 65535) return { ok: false, port: def.default };
    }
    set.add(candidate);
    ports[def.name] = candidate;
    byContainerPort.set(def.container, candidate);
  }
  return { ok: true, ports };
}
