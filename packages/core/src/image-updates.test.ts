import { describe, expect, it } from "vitest";
import { compareDigests, fetchRemoteDigest, parseBearerChallenge, parseImageRef } from "./image-updates";

const DIGEST = `sha256:${"a".repeat(64)}`;
const OTHER = `sha256:${"b".repeat(64)}`;

describe("parseImageRef", () => {
  it.each([
    ["postgres:17-alpine", { registry: "registry-1.docker.io", repository: "library/postgres", tag: "17-alpine" }],
    ["jellyfin/jellyfin", { registry: "registry-1.docker.io", repository: "jellyfin/jellyfin", tag: "latest" }],
    ["lscr.io/linuxserver/sonarr:latest", { registry: "lscr.io", repository: "linuxserver/sonarr", tag: "latest" }],
    ["ghcr.io/immich-app/immich-server:v3.0.2", { registry: "ghcr.io", repository: "immich-app/immich-server", tag: "v3.0.2" }],
    ["docker.io/library/redis:7", { registry: "registry-1.docker.io", repository: "library/redis", tag: "7" }],
    ["registry.example.com:5000/team/app:1.2", { registry: "registry.example.com:5000", repository: "team/app", tag: "1.2" }],
  ])("reads %s", (image, expected) => {
    expect(parseImageRef(image)).toEqual(expected);
  });

  it.each(["", `postgres@${DIGEST}`, DIGEST, "localhost:5000/app:1", "bad/tag:x y", "a/../b:1"])("skips %j", (image) => {
    expect(parseImageRef(image)).toBeNull();
  });
});

describe("parseBearerChallenge", () => {
  it("reads realm, service and scope", () => {
    expect(parseBearerChallenge('Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:a/b:pull"')).toEqual({
      realm: "https://ghcr.io/token",
      params: { service: "ghcr.io", scope: "repository:a/b:pull" },
    });
  });

  it("refuses other schemes and plain http realms", () => {
    expect(parseBearerChallenge('Basic realm="x"')).toBeNull();
    expect(parseBearerChallenge('Bearer realm="http://evil/token"')).toBeNull();
    expect(parseBearerChallenge(null)).toBeNull();
  });
});

describe("fetchRemoteDigest", () => {
  const ref = { registry: "ghcr.io", repository: "a/b", tag: "latest" };

  it("gets an anonymous token when asked, then reads the digest", async () => {
    const calls: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (url.startsWith("https://ghcr.io/token")) return Response.json({ token: "t0k" });
      if (!auth) return new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="https://ghcr.io/token",service="ghcr.io"' } });
      expect(auth).toBe("Bearer t0k");
      return new Response(null, { status: 200, headers: { "docker-content-digest": DIGEST } });
    }) as typeof fetch;
    await expect(fetchRemoteDigest(ref, fake)).resolves.toBe(DIGEST);
    expect(calls).toEqual([
      "HEAD https://ghcr.io/v2/a/b/manifests/latest",
      "GET https://ghcr.io/token?service=ghcr.io&scope=repository%3Aa%2Fb%3Apull",
      "HEAD https://ghcr.io/v2/a/b/manifests/latest",
    ]);
  });

  it("follows an https redirect, with the token only for its own hosts", async () => {
    const seen: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      seen.push(`${url} ${auth ? "auth" : "-"}`);
      if (url.startsWith("https://ghcr.io/token")) return Response.json({ token: "t" });
      if (url.startsWith("https://lscr.io/")) {
        if (!auth) return new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="https://ghcr.io/token",service="ghcr.io"' } });
        return new Response(null, { status: 307, headers: { location: "https://ghcr.io/v2/a/b/manifests/latest" } });
      }
      return new Response(null, { status: 200, headers: { "docker-content-digest": DIGEST } });
    }) as typeof fetch;
    await expect(fetchRemoteDigest({ registry: "lscr.io", repository: "a/b", tag: "latest" }, fake)).resolves.toBe(DIGEST);
    expect(seen.at(-1)).toBe("https://ghcr.io/v2/a/b/manifests/latest auth");

    const toHttp = (async () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/x" } })) as unknown as typeof fetch;
    await expect(fetchRemoteDigest(ref, toHttp)).rejects.toThrow("off https");
    const loop = (async () => new Response(null, { status: 302, headers: { location: "https://ghcr.io/again" } })) as unknown as typeof fetch;
    await expect(fetchRemoteDigest(ref, loop)).rejects.toThrow("too many");
  });

  it("refuses a huge token answer", async () => {
    const fake = (async (url: string) => {
      if (url.includes("/token")) return new Response("x".repeat(70 * 1024));
      return new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="https://ghcr.io/token"' } });
    }) as typeof fetch;
    await expect(fetchRemoteDigest(ref, fake)).rejects.toThrow("too large");
  });

  it("fails on a missing tag or a bad digest", async () => {
    const notFound = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
    await expect(fetchRemoteDigest(ref, notFound)).rejects.toThrow("404");
    const junk = (async () => new Response(null, { status: 200, headers: { "docker-content-digest": "md5:x" } })) as unknown as typeof fetch;
    await expect(fetchRemoteDigest(ref, junk)).rejects.toThrow("digest");
  });
});

describe("compareDigests", () => {
  it("is current when the pulled digest is the registry's", () => {
    expect(compareDigests([`lscr.io/linuxserver/sonarr@${DIGEST}`], DIGEST)).toBe("current");
    expect(compareDigests([`lscr.io/linuxserver/sonarr@${OTHER}`], DIGEST)).toBe("available");
    expect(compareDigests([], DIGEST)).toBe("unknown");
  });
});
