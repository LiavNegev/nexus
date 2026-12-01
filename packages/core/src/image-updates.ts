// Is there a newer image for a container? Compares the digest the local image was
// pulled with against the digest its registry serves for the same tag now. Only
// HEAD requests with anonymous tokens: nothing is pulled, and Docker Hub does not
// count HEAD requests against its pull limit.

export interface ImageRef {
  /** Host to call, e.g. registry-1.docker.io, ghcr.io, lscr.io. */
  registry: string;
  /** Repository path at that registry, e.g. library/postgres, linuxserver/sonarr. */
  repository: string;
  tag: string;
}

/**
 * Splits an image reference as Docker does. Returns null for references pinned to a
 * digest (they never update) and for names that are not registry references.
 */
export function parseImageRef(image: string): ImageRef | null {
  const ref = image.trim();
  if (!ref || ref.includes("@") || ref.startsWith("sha256:")) return null;
  const parts = ref.split("/");
  const first = parts[0]!;
  const hasRegistry = parts.length > 1 && (first.includes(".") || first.includes(":") || first === "localhost");
  let registry = hasRegistry ? first : "docker.io";
  let path = (hasRegistry ? parts.slice(1) : parts).join("/");

  const colon = path.lastIndexOf(":");
  let tag = "latest";
  if (colon !== -1) {
    tag = path.slice(colon + 1);
    path = path.slice(0, colon);
  }
  if (registry === "docker.io" || registry === "index.docker.io") {
    registry = "registry-1.docker.io";
    if (!path.includes("/")) path = `library/${path}`;
  }
  path = path.toLowerCase();
  if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/.test(path)) return null;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag)) return null;
  if (!/^[a-zA-Z0-9.-]+(?::\d+)?$/.test(registry) || registry === "localhost" || registry.startsWith("localhost:")) return null;
  return { registry, repository: path, tag };
}

/** Reads `Bearer realm="…",service="…",scope="…"`. */
export function parseBearerChallenge(header: string | null): { realm: string; params: Record<string, string> } | null {
  if (!header || !/^bearer\s/i.test(header)) return null;
  const params: Record<string, string> = {};
  for (const match of header.slice(7).matchAll(/([a-zA-Z]+)="([^"]*)"/g)) params[match[1]!.toLowerCase()] = match[2]!;
  const realm = params.realm;
  delete params.realm;
  if (!realm) return null;
  try {
    if (new URL(realm).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { realm, params };
}

const ACCEPT = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
].join(",");

type Fetch = typeof fetch;

const MAX_REDIRECTS = 3;
const MAX_TOKEN_BYTES = 64 * 1024;

/** The body as text, refusing to hold more than `limit` bytes of it. */
async function readCapped(response: Response, limit: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("token answer too large");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Digest the registry serves for the tag right now. Throws when it cannot be read. */
export async function fetchRemoteDigest(ref: ImageRef, fetchImpl: Fetch = fetch, timeoutMs = 15_000): Promise<string> {
  const start = `https://${ref.registry}/v2/${ref.repository}/manifests/${encodeURIComponent(ref.tag)}`;
  /**
   * HEAD with redirects followed by hand (lscr.io sends its manifests to ghcr.io): every hop
   * must be https before it is requested, and the token goes only to the hosts it was for.
   */
  const head = async (authorization?: string, tokenHost?: string) => {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const host = new URL(url).host;
      const sendToken = authorization && (host === ref.registry || host === tokenHost);
      const response = await fetchImpl(url, {
        method: "HEAD",
        headers: { Accept: ACCEPT, ...(sendToken ? { Authorization: authorization } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "manual",
      });
      if (response.status < 300 || response.status >= 400) return response;
      const location = response.headers.get("location");
      if (!location) throw new Error("registry redirect without a location");
      const next = new URL(location, url);
      if (next.protocol !== "https:") throw new Error("registry redirected off https");
      url = next.toString();
    }
    throw new Error("too many registry redirects");
  };

  let response = await head();
  if (response.status === 401) {
    const challenge = parseBearerChallenge(response.headers.get("www-authenticate"));
    if (!challenge) throw new Error("registry wants a login");
    const query = new URLSearchParams({ ...challenge.params, scope: challenge.params.scope ?? `repository:${ref.repository}:pull` });
    const tokenResponse = await fetchImpl(`${challenge.realm}?${query}`, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
    if (!tokenResponse.ok) throw new Error(`token request failed (${tokenResponse.status})`);
    const body = JSON.parse(await readCapped(tokenResponse, MAX_TOKEN_BYTES)) as { token?: string; access_token?: string };
    const token = body.token ?? body.access_token;
    if (!token) throw new Error("no token in the registry's answer");
    response = await head(`Bearer ${token}`, new URL(challenge.realm).host);
  }
  if (!response.ok) throw new Error(`registry answered ${response.status}`);
  const digest = response.headers.get("docker-content-digest");
  if (!digest || !/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error("registry sent no digest");
  return digest;
}

export type UpdateStatus = "current" | "available" | "unknown";

/**
 * "available" when none of the digests the local image was pulled with is the one the
 * registry serves now. Images built locally have no pull digest: "unknown".
 */
export function compareDigests(repoDigests: readonly string[], remoteDigest: string): UpdateStatus {
  if (repoDigests.length === 0) return "unknown";
  return repoDigests.some((entry) => entry.endsWith(`@${remoteDigest}`)) ? "current" : "available";
}
