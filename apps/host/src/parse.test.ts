import { describe, expect, it } from "vitest";
import { databaseInfo, envMap, imageVersion, newerKernelInstalled, parseAptPolicy, parseAptSimulation, parseImageRef, sameDatabaseMajor } from "./parse.ts";

describe("parseImageRef", () => {
  it("reads references as Docker does", () => {
    expect(parseImageRef("postgres:17-alpine")).toEqual({ registry: "registry-1.docker.io", repository: "library/postgres", tag: "17-alpine" });
    expect(parseImageRef("lscr.io/linuxserver/sonarr")).toEqual({ registry: "lscr.io", repository: "linuxserver/sonarr", tag: "latest" });
    expect(parseImageRef("127.0.0.1:5000/a/b:1")).toEqual({ registry: "127.0.0.1:5000", repository: "a/b", tag: "1" });
  });
  it("refuses digests, options and nonsense", () => {
    for (const bad of ["", "a@sha256:00", "sha256:00", "--help", "a b", "a/../b", "a:$(id)", "A/b"]) expect(parseImageRef(bad), bad).toBeNull();
  });
});

describe("database major versions", () => {
  const image = (ref: string, env: string[] = [], version?: string) => ({ ref, env, labels: version ? { "org.opencontainers.image.version": version } : null });

  it("Postgres: the variable decides, also for images built on it", () => {
    expect(databaseInfo(image("ghcr.io/immich-app/postgres:14-vectorchord0.4.3@sha256:ab", ["PG_MAJOR=14"]))).toEqual({ engine: "postgres", major: "14" });
    expect(databaseInfo(image("example/my-app-db:latest", ["PG_MAJOR=16"]))).toEqual({ engine: "postgres", major: "16" });
    expect(sameDatabaseMajor(image("postgres:latest", ["PG_MAJOR=17"]), image("postgres:latest", ["PG_MAJOR=18"]))).toBe(false);
    expect(sameDatabaseMajor(image("postgres:17", ["PG_MAJOR=17", "PG_VERSION=17.1"]), image("postgres:17", ["PG_MAJOR=17", "PG_VERSION=17.2"]))).toBe(true);
  });
  it("MariaDB, MySQL and MongoDB compare two numbers", () => {
    expect(sameDatabaseMajor(image("mariadb:11", ["MARIADB_VERSION=1:11.4.2+maria~ubu"]), image("mariadb:11", ["MARIADB_VERSION=1:11.8.1+maria~ubu"]))).toBe(false);
    expect(sameDatabaseMajor(image("mariadb:11.4", ["MARIADB_VERSION=1:11.4.2+maria"]), image("mariadb:11.4", ["MARIADB_VERSION=1:11.4.5+maria"]))).toBe(true);
    expect(sameDatabaseMajor(image("mysql:8", ["MYSQL_MAJOR=8.0"]), image("mysql:8", ["MYSQL_MAJOR=8.4"]))).toBe(false);
    expect(sameDatabaseMajor(image("mongo:7", ["MONGO_MAJOR=7.0"]), image("mongo:7", ["MONGO_MAJOR=8.0"]))).toBe(false);
  });
  it("falls back to the label and the tag, and refuses what it cannot tell", () => {
    expect(sameDatabaseMajor(image("valkey/valkey:9"), image("valkey/valkey:9"))).toBe(true);
    expect(sameDatabaseMajor(image("redis:alpine"), image("redis:alpine"))).toBe(false);
    expect(sameDatabaseMajor(image("mysql:8"), image("mysql:8"))).toBe(false);
    expect(sameDatabaseMajor(image("influxdb:latest", [], "2.7.1"), image("influxdb:latest", [], "3.0.0"))).toBe(false);
    expect(sameDatabaseMajor(image("clickhouse/clickhouse-server:latest", ["CLICKHOUSE_VERSION=24.8.1"]), image("clickhouse/clickhouse-server:latest", ["CLICKHOUSE_VERSION=25.1.1"]))).toBe(false);
  });
  it("an image that stops or starts being a database is refused", () => {
    expect(sameDatabaseMajor(image("example/x:1"), image("example/x:1", ["PG_MAJOR=17"]))).toBe(false);
  });
  it("tools with a database's name are not databases", () => {
    for (const ref of ["oliver006/redis_exporter:latest", "mongo-express", "redis/redisinsight:latest", "jellyfin/jellyfin:latest"]) expect(databaseInfo(image(ref)), ref).toBeNull();
  });
});

it("imageVersion prefers the label over the digest", () => {
  expect(imageVersion({ "org.opencontainers.image.version": "v3.0.2" }, "x@sha256:abcdef0123456789")).toBe("v3.0.2");
  expect(imageVersion(null, "x@sha256:abcdef0123456789")).toBe("abcdef012345");
  expect(imageVersion(null, null)).toBeNull();
});

it("envMap keeps '=' inside values", () => {
  expect(envMap(["A=b=c", "EMPTY="])).toEqual(new Map([["A", "b=c"], ["EMPTY", ""]]));
});

describe("apt output (real lines from Debian 13)", () => {
  const upgrade = `Reading package lists...
Inst linux-libc-dev [6.12.94-1] (6.12.118-1 Debian-Security:13/stable-security [all]) []
Inst docker.io [26.1.5+dfsg1-9+b13] (26.1.5+dfsg1-9+deb13u1+b1 Debian:13.8/stable [amd64])
Inst linux-image-6.12.118+deb13-amd64 (6.12.118-1 Debian-Security:13/stable-security [amd64])
Inst zip [3.0-15] (3.0-15+deb13u1 Debian:13.8/stable, Debian-Security:13/stable-security [amd64])
Inst cloudflared [2026.7.3] (2026.11.2 cloudflared:pkg.cloudflare.com [amd64])
Conf zip (3.0-15+deb13u1 Debian:13.8/stable [amd64])`;

  it("lists packages, new ones, security fixes and Docker", () => {
    expect(parseAptSimulation(upgrade, "13")).toEqual({
      blocked: null, restartsDocker: true,
      packages: [
        { name: "linux-libc-dev", currentVersion: "6.12.94-1", newVersion: "6.12.118-1", security: true },
        { name: "docker.io", currentVersion: "26.1.5+dfsg1-9+b13", newVersion: "26.1.5+dfsg1-9+deb13u1+b1", security: false },
        { name: "linux-image-6.12.118+deb13-amd64", currentVersion: null, newVersion: "6.12.118-1", security: true },
        { name: "zip", currentVersion: "3.0-15", newVersion: "3.0-15+deb13u1", security: true },
        { name: "cloudflared", currentVersion: "2026.7.3", newVersion: "2026.11.2", security: false },
      ],
    });
  });
  it("stops for a removal or another release", () => {
    expect(parseAptSimulation(`${upgrade}\nRemv old-thing [1.0]`, "13").blocked).toBe("would_remove");
    expect(parseAptSimulation("Inst bash [5.2] (5.3 Debian:14.0/stable [amd64])", "13").blocked).toBe("release_change");
  });
  it("reads apt-cache policy", () => {
    const text = "cloudflared:\n  Installed: 2026.7.3\n  Candidate: 2026.11.2\n  Version table:\n     2026.11.2 500\nrunc:\n  Installed: (none)\n  Candidate: 1.1\n";
    expect(parseAptPolicy(text)).toEqual(new Map([["cloudflared", { installed: "2026.7.3", candidate: "2026.11.2" }], ["runc", { installed: null, candidate: "1.1" }]]));
  });
});

it("newerKernelInstalled compares numbers, not text, within one flavour", () => {
  const running = "6.12.94+deb13-amd64";
  expect(newerKernelInstalled(["vmlinuz-6.12.86+deb13-amd64", "vmlinuz-6.12.94+deb13-amd64", "config-6.12.118+deb13-amd64"], running)).toBe(false);
  expect(newerKernelInstalled(["vmlinuz-6.12.94+deb13-amd64", "vmlinuz-6.12.118+deb13-amd64"], running)).toBe(true);
  expect(newerKernelInstalled(["vmlinuz-6.12.118+deb13-cloud-amd64"], running)).toBe(false);
});
