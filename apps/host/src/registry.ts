import type { Config } from "./config.ts";
import { parseImageRef, type ImageRef } from "./parse.ts";

// What does the registry serve for a tag now? Same approach as packages/core/src/image-updates.ts:
// anonymous, https only, redirects followed by hand so the token only goes to the hosts it is for.

const INDEX = ["application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json"];
const MANIFEST = ["application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"];
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_BODY = 4 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const ARCH: Record<string, string> = { x64: "amd64", arm64: "arm64", arm: "arm", ia32: "386" };

export interface RemoteImage {
  digest: string;
  env: string[];
  labels: Record<string, string>;
}

async function readCapped(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (response.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY) throw new Error("registry answer too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export class RegistryClient {
  private readonly ref: ImageRef;
  private readonly insecure: boolean;
  private readonly fetchImpl: typeof fetch;
  private token: { value: string; host: string } | null = null;

  constructor(ref: ImageRef, config: Pick<Config, "insecureRegistries">, fetchImpl: typeof fetch = fetch) {
    this.ref = ref;
    this.insecure = config.insecureRegistries.includes(ref.registry);
    this.fetchImpl = fetchImpl;
  }

  private allowed(url: URL): boolean {
    return url.protocol === "https:" || (this.insecure && url.protocol === "http:" && url.host === this.ref.registry);
  }

  private async send(method: string, path: string, accept: string[]): Promise<Response> {
    let url = new URL(`${this.insecure ? "http" : "https"}://${this.ref.registry}/v2/${this.ref.repository}/${path}`);
    for (let hop = 0; hop <= 4; hop++) {
      if (!this.allowed(url)) throw new Error("registry redirected off https");
      const sendToken = this.token && (url.host === this.ref.registry || url.host === this.token.host);
      const response = await this.fetchImpl(url, {
        method,
        headers: { Accept: accept.join(","), ...(sendToken ? { Authorization: `Bearer ${this.token!.value}` } : {}) },
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status < 300 || response.status >= 400) return response;
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) throw new Error("registry redirect without a location");
      url = new URL(location, url);
    }
    throw new Error("too many registry redirects");
  }

  private async request(method: string, path: string, accept: string[]): Promise<Response> {
    let response = await this.send(method, path, accept);
    if (response.status === 401 && !this.token) {
      await response.body?.cancel();
      await this.login(response.headers.get("www-authenticate") ?? "");
      response = await this.send(method, path, accept);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`registry answered ${response.status}`);
    }
    return response;
  }

  private async login(challenge: string): Promise<void> {
    if (!/^bearer\s/i.test(challenge)) throw new Error("registry wants a login");
    const params = Object.fromEntries([...challenge.matchAll(/([a-zA-Z]+)="([^"]*)"/g)].map((m) => [m[1]!.toLowerCase(), m[2]!]));
    const realm = new URL(params.realm ?? "");
    if (realm.protocol !== "https:") throw new Error("registry login is not https");
    if (params.service) realm.searchParams.set("service", params.service);
    realm.searchParams.set("scope", params.scope ?? `repository:${this.ref.repository}:pull`);
    const response = await this.fetchImpl(realm, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`registry login answered ${response.status}`);
    const body = JSON.parse(await readCapped(response)) as { token?: string; access_token?: string };
    const value = body.token ?? body.access_token;
    if (!value) throw new Error("registry sent no token");
    this.token = { value, host: realm.host };
  }

  /** Digest behind the tag. HEAD: Docker Hub does not count it against the pull limit. */
  async digest(): Promise<string> {
    const response = await this.request("HEAD", `manifests/${this.ref.tag}`, [...INDEX, ...MANIFEST]);
    const digest = response.headers.get("docker-content-digest") ?? "";
    if (!DIGEST.test(digest)) throw new Error("registry sent no digest");
    return digest;
  }

  /** Labels and variables of the image for this machine, without pulling it. */
  async describe(digest: string): Promise<RemoteImage> {
    type Manifest = { manifests?: { digest: string; platform?: { os?: string; architecture?: string } }[]; config?: { digest: string } };
    const json = async (path: string, accept: string[]) => JSON.parse(await readCapped(await this.request("GET", path, accept))) as unknown;
    let manifest = (await json(`manifests/${digest}`, [...INDEX, ...MANIFEST])) as Manifest;
    if (manifest.manifests) {
      const mine = manifest.manifests.find((m) => m.platform?.os === "linux" && m.platform.architecture === ARCH[process.arch]);
      if (!mine || !DIGEST.test(mine.digest)) throw new Error("no image for this machine");
      manifest = (await json(`manifests/${mine.digest}`, MANIFEST)) as Manifest;
    }
    const blob = manifest.config?.digest ?? "";
    if (!DIGEST.test(blob)) throw new Error("image without a config");
    const image = (await json(`blobs/${blob}`, ["*/*"])) as { config?: { Env?: string[] | null; Labels?: Record<string, string> | null } };
    return { digest, env: image.config?.Env ?? [], labels: image.config?.Labels ?? {} };
  }
}

export function registryFor(image: string, config: Pick<Config, "insecureRegistries">): RegistryClient | null {
  const ref = parseImageRef(image);
  return ref ? new RegistryClient(ref, config) : null;
}
