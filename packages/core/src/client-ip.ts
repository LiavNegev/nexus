/**
 * Who is really on the other end of a request (ADR-023).
 *
 * The problem: any header a client sends (X-Forwarded-For, CF-Connecting-IP) can be made up. Next's
 * Node server also keeps a client-sent X-Forwarded-For (it only fills it in when it is missing), so
 * the real TCP peer is not visible to the app by itself. `apps/web/peer-guard.cjs` is preloaded into
 * the web process and writes the TCP peer address into `x-nexus-peer` on every request, replacing
 * whatever the client sent. Everything below trusts only that header.
 *
 * The rule: the client is the TCP peer, unless the peer is one of TRUSTED_PROXY_IPS (the Cloudflare
 * tunnel connector or a Tailscale serve on the Docker host, which the container sees as the Docker
 * bridge gateway). Only then the address those proxies report is believed: CF-Connecting-IP first,
 * else the last X-Forwarded-For entry that is not itself a trusted proxy.
 *
 * Pure and free of Node-only APIs: the Next proxy (middleware) uses it too.
 */

/** Set by apps/web/peer-guard.cjs from the socket, never by a client (it is overwritten). */
export const PEER_HEADER = "x-nexus-peer";
/** Set by the Next proxy from the resolved address, for libraries that read one header (better-auth). */
export const CLIENT_IP_HEADER = "x-nexus-client-ip";

interface Net {
  bytes: Uint8Array;
  prefix: number;
}

export interface TrustedProxies {
  nets: Net[];
  /** Entries that are neither an IP nor a CIDR range; ignored (a typo must not trust everything). */
  invalid: string[];
}

/** 4 or 16 bytes, or null when the text is not an IP address. IPv4-mapped IPv6 becomes IPv4. */
export function ipToBytes(text: string): Uint8Array | null {
  const value = text.trim();
  if (!value || value.length > 64) return null;
  if (!value.includes(":")) {
    const parts = value.split(".");
    if (parts.length !== 4) return null;
    const out = new Uint8Array(4);
    for (let i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i]!)) return null;
      const n = Number(parts[i]);
      if (n > 255) return null;
      out[i] = n;
    }
    return out;
  }
  let rest = value.toLowerCase();
  if (!/^[0-9a-f:.]+$/.test(rest)) return null;
  // Embedded IPv4 tail ("::ffff:1.2.3.4"): turn it into two hex groups.
  const dot = rest.lastIndexOf(".");
  if (dot !== -1) {
    const colon = rest.lastIndexOf(":");
    const v4 = ipToBytes(rest.slice(colon + 1));
    if (!v4 || v4.length !== 4) return null;
    rest = `${rest.slice(0, colon + 1)}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`;
  }
  const halves = rest.split("::");
  if (halves.length > 2) return null;
  const side = (s: string) => (s === "" ? [] : s.split(":"));
  const left = side(halves[0]!);
  const right = halves.length === 2 ? side(halves[1]!) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length > 7) return null;
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const out = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i]!)) return null;
    const n = parseInt(groups[i]!, 16);
    out[i * 2] = n >> 8;
    out[i * 2 + 1] = n & 255;
  }
  const mapped = out.slice(0, 10).every((b) => b === 0) && out[10] === 255 && out[11] === 255;
  return mapped ? out.slice(12) : out;
}

/** Canonical text for an address (what is stored and used as a key). */
export function bytesToIp(bytes: Uint8Array): string {
  if (bytes.length === 4) return Array.from(bytes).join(".");
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) groups.push(((bytes[i]! << 8) | bytes[i + 1]!).toString(16));
  return groups.join(":");
}

/** The address as text, canonical, or null when it is not an IP. */
export function normalizeIp(text: string | null | undefined): string | null {
  const bytes = text ? ipToBytes(text) : null;
  return bytes ? bytesToIp(bytes) : null;
}

function inNet(bytes: Uint8Array, net: Net): boolean {
  if (bytes.length !== net.bytes.length) return false;
  let bits = net.prefix;
  for (let i = 0; i < bytes.length && bits > 0; i++) {
    const take = Math.min(bits, 8);
    const mask = (0xff << (8 - take)) & 0xff;
    if ((bytes[i]! & mask) !== (net.bytes[i]! & mask)) return false;
    bits -= take;
  }
  return true;
}

/** "172.18.0.1, 10.0.0.0/8, fd00::/8" (comma or space separated). */
export function parseTrustedProxies(value: string | null | undefined): TrustedProxies {
  const result: TrustedProxies = { nets: [], invalid: [] };
  for (const entry of (value ?? "").split(/[\s,]+/).filter(Boolean)) {
    const slash = entry.indexOf("/");
    const bytes = ipToBytes(slash === -1 ? entry : entry.slice(0, slash));
    const prefixText = slash === -1 ? null : entry.slice(slash + 1);
    const max = bytes ? bytes.length * 8 : 0;
    // A prefix is written for the address family as typed ("::ffff:1.2.3.4/120" is rare; not supported).
    if (!bytes || (prefixText !== null && !/^\d{1,3}$/.test(prefixText)) || (prefixText !== null && Number(prefixText) > max)) {
      result.invalid.push(entry);
      continue;
    }
    result.nets.push({ bytes, prefix: prefixText === null ? max : Number(prefixText) });
  }
  return result;
}

export function isTrustedProxy(ip: string | null, trusted: TrustedProxies): boolean {
  const bytes = ip ? ipToBytes(ip) : null;
  return bytes !== null && trusted.nets.some((net) => inNet(bytes, net));
}

let cached: { source: string; value: TrustedProxies } | null = null;
/** TRUSTED_PROXY_IPS from the environment, parsed once per distinct value. */
export function trustedProxiesFromEnv(env: Record<string, string | undefined> = globalThis.process?.env ?? {}): TrustedProxies {
  const source = env.TRUSTED_PROXY_IPS ?? "";
  if (!cached || cached.source !== source) cached = { source, value: parseTrustedProxies(source) };
  return cached.value;
}

/**
 * The client's address, or null when the TCP peer is unknown (the preload is not running, e.g.
 * `next dev`): then nothing is trusted and callers fall back to a shared "unknown" bucket.
 */
export function resolveClientIp(headers: Pick<Headers, "get">, trusted: TrustedProxies = trustedProxiesFromEnv()): string | null {
  const peer = normalizeIp(headers.get(PEER_HEADER));
  if (!peer) return null;
  if (!isTrustedProxy(peer, trusted)) return peer;

  const cf = normalizeIp(headers.get("cf-connecting-ip"));
  if (cf) return cf;

  // A normal reverse proxy appends the address it saw: walk from the right, skip our own proxies.
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((hop) => hop.trim()).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = normalizeIp(hops[i]);
    if (!hop) return peer; // garbage in the chain: do not guess
    if (!isTrustedProxy(hop, trusted)) return hop;
  }
  return peer;
}

/**
 * Key for rate limits: the address, with an IPv6 client reduced to its /64 (one household or
 * host owns a whole /64, so per-address keys would let it dodge any limit).
 */
export function rateLimitKey(headers: Pick<Headers, "get">, trusted: TrustedProxies = trustedProxiesFromEnv()): string {
  const ip = resolveClientIp(headers, trusted);
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  return `${ip.split(":").slice(0, 4).join(":")}::/64`;
}
