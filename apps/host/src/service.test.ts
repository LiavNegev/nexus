import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { components } from "../../../packages/core/src/api/openapi.gen.ts";
import { backupMounts, newBackupFolder, restoreMounts, rotateBackups, writeManifest } from "./backup.ts";
import { deployTag } from "./components.ts";
import { parseConfig } from "./config.ts";
import { healthTimeoutMs } from "./container-update.ts";
import { composeRef, secretsOf, type Container, type Image } from "./docker.ts";
import { afterProcessGone, JobLog, JobStore, publicJob, wholeCharacters } from "./jobs.ts";
import { dependentsOf, measure, mountReason, planMounts, type BackupMount } from "./mounts.ts";
import { describe as describeContainer } from "./plan.ts";
import { RegistryClient } from "./registry.ts";
import { acceptedWarnings } from "./server.ts";
import type * as Own from "./types.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), "nexus-host-test-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

// The service has its own copy of the contract's types. These lines do not compile when they differ.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
type Api = components["schemas"];
const contract: [Same<Own.ServerUpdates, Api["ServerUpdates"]>, Same<Own.ServerJob, Api["ServerJob"]>, Same<Own.ContainerUpdatePlan, Api["ContainerUpdatePlan"]>] = [true, true, true];

function container(name: string, extra: { image?: string; labels?: Record<string, string>; mounts?: Container["Mounts"]; network?: string; status?: string } = {}): Container {
  return {
    Id: `id-${name}`, Name: `/${name}`, Image: "sha256:old", RestartCount: 0,
    Config: { Image: extra.image ?? "example/app:1", Env: [], Labels: extra.labels ?? compose("stack", name) },
    HostConfig: { NetworkMode: extra.network ?? "bridge" }, State: { Status: extra.status ?? "running", StartedAt: "", ExitCode: 0 }, Mounts: extra.mounts ?? [],
  };
}
const compose = (project: string, service: string, file = import.meta.filename) => ({
  "com.docker.compose.project": project, "com.docker.compose.service": service, "com.docker.compose.oneoff": "False",
  "com.docker.compose.project.config_files": file, "com.docker.compose.project.working_dir": path.dirname(file),
});
const bind = (Source: string, RW = true) => ({ Type: "bind", Source, Destination: "/data", RW });

describe("config", () => {
  it("the contract types match", () => expect(contract).toHaveLength(3));
  it("fills in defaults", () => expect(parseConfig({}).keepBackups).toBe(3));
  it.each([
    [{ socketPth: "/x" }], [{ stateDir: "relative" }], [{ backupDir: "/a/../b" }], [{ stateDir: "/" }], [{ liveDir: "/x" }], [{ liveDir: "/x", liveOwner: "root" }],
    [{ liveDir: "/x", liveOwner: "-u" }], [{ dryRunHost: true }], [{ insecureRegistries: ["127.0.0.1:5000"] }],
    [{ dryRunHost: true, onlyContainers: "nexus-hosttest-", insecureRegistries: ["evil.example"] }], [{ keepBackups: 0 }], [[]], [null],
  ])("refuses %j", (value) => expect(() => parseConfig(value)).toThrow());
});

describe("who can be updated", () => {
  const image: Image = { Id: "sha256:old", RepoDigests: ["example/app@sha256:aaa"], Config: { Env: [], Labels: { "org.opencontainers.image.version": "1.0" } } };
  const cached = { digest: "sha256:bbb", version: "2.0", env: [], labels: {}, error: null };
  const look = (c: Container, others: Container[] = [], img: Image | undefined = image) => describeContainer(c, img, [c, ...others], { [c.Config.Image]: cached }, "home-panel");

  it("an update that is waiting", () => expect(look(container("a"))).toMatchObject({ status: "available", currentVersion: "1.0", newVersion: "2.0", blocked: null, warnings: [] }));
  it.each([
    ["own_stack", container("a", { labels: compose("home-panel", "web") })],
    ["store_app", container("a", { labels: compose("home-panel-app-jellyfin", "x") })],
    ["not_compose", container("a", { labels: {} })],
    ["not_compose", container("a", { labels: { ...compose("s", "a"), "com.docker.compose.oneoff": "True" } })],
    ["compose_missing", container("a", { labels: compose("s", "a", "/nonexistent/compose.yaml") })],
    ["pinned_digest", container("a", { image: "example/app:1@sha256:aaa" })],
  ])("%s", (reason, c) => expect(look(c).blocked).toBe(reason));
  it("local_image", () => expect(look(container("a"), [], { ...image, RepoDigests: [] }).blocked).toBe("local_image"));
  it("database_major", () => expect(look(container("a", { image: "redis:latest" })).blocked).toBe("database_major"));
  it("several copies of one service", () => expect(look(container("a"), [container("b", { labels: compose("stack", "a") })]).blocked).toBe("not_compose"));
  it("an image that brings its own Compose labels is not trusted", () => {
    expect(look(container("a"), [], { ...image, Config: { Env: [], Labels: { "com.docker.compose.project.config_files": "/data/compose.yaml" } } }).blocked).toBe("not_compose");
    // "compose build" does put the project's name on an image.
    expect(look(container("a"), [], { ...image, Config: { Env: [], Labels: { "com.docker.compose.project": "stack" } } }).blocked).toBeNull();
  });
  it("containers on its network", () => {
    const a = container("a");
    const vpnClient = container("b", { network: "container:id-a" });
    expect(dependentsOf(a, [a, vpnClient])).toEqual([vpnClient]);
    expect(look(a, [vpnClient]).warnings).toEqual(["restarts_dependents"]);
    expect(look(a, [container("b", { network: "container:id-a", labels: {} })]).blocked).toBe("not_compose");
  });
  it("names that could become options are not Compose services", () => {
    expect(composeRef({ ...compose("s", "--rm") })).toBeNull();
    expect(composeRef({ ...compose("--rm", "a") })).toBeNull();
  });
});

describe("mounts", () => {
  const own = container("a");
  it("knows what is not the container's own data", () => {
    for (const source of ["/var/run/docker.sock", "/proc", "/sys/fs/cgroup", "/etc/localtime", "/dev/dri"]) expect(mountReason(bind(source), own, [own]), source).toBe("system");
    expect(mountReason(bind("/srv/media", false), own, [own])).toBe("read_only");
    for (const source of ["/", "/home", "/home/someone", "/var/lib/docker"]) expect(mountReason(bind(source), own, [own]), source).toBe("shared");
    expect(mountReason(bind("/opt/app/config"), own, [own])).toBeNull();
  });
  it("a folder another container writes to is shared, also a parent or child of it", () => {
    const other = (source: string, rw = true) => container("b", { mounts: [bind(source, rw)] });
    expect(mountReason(bind("/srv/data"), own, [own, other("/srv/data/media")])).toBe("shared");
    expect(mountReason(bind("/srv/data/media"), own, [own, other("/srv/data")])).toBe("shared");
    expect(mountReason(bind("/srv/data"), own, [own, other("/srv/data", false)])).toBeNull();
    expect(mountReason(bind("/srv/data"), own, [own, other("/srv/data2")])).toBeNull();
  });
  it("sees that two containers use one folder through a symlink", async () => {
    const real = path.join(dir, "real");
    mkdirSync(real);
    symlinkSync(real, path.join(dir, "link"));
    const a = container("a", { mounts: [bind(path.join(dir, "link"))] });
    const b = container("b", { mounts: [bind(real)] });
    expect((await planMounts(a, [a, b], 1e9))[0]).toMatchObject({ backedUp: false, reason: "shared" });
    expect((await planMounts(b, [a, b], 1e9))[0]).toMatchObject({ backedUp: false, reason: "shared" });
    expect((await planMounts(b, [b], 1e9))[0]).toMatchObject({ backedUp: true, reason: null });
  });
  it("a folder with another disk mounted inside is not backed up", async () => {
    // /dev holds /dev/shm and /dev/pts on every Linux.
    expect(await measure("/dev", 1e12)).toBeNull();
  });
  it("stops measuring at the limit", async () => {
    writeFileSync(path.join(dir, "f"), Buffer.alloc(100_000));
    expect(await measure(dir, 50_000)).toBeNull();
    expect(await measure(dir, 10_000_000)).toBeGreaterThanOrEqual(100_000);
  });
});

describe("backup and restore", () => {
  it("brings back content, modes, links and deletes what came later; a damaged archive deletes nothing", async () => {
    const data = path.join(dir, "data");
    mkdirSync(path.join(data, "sub"), { recursive: true });
    writeFileSync(path.join(data, "sub/-odd name\n"), "one", { mode: 0o640 });
    execFileSync("ln", ["-s", "sub", path.join(data, "link")]);
    const single = path.join(dir, "--single.conf");
    writeFileSync(single, "setting");
    const mount = (real: string, isDirectory: boolean): BackupMount => ({ source: real, destination: real, bytes: 1, backedUp: true, reason: null, real, isDirectory });
    const log = new JobLog(path.join(dir, "log"));
    const folder = newBackupFolder(path.join(dir, "backups"), "app");
    const mounts = await backupMounts([mount(data, true), mount(single, false)], folder, log);
    writeManifest(folder, { container: "app", image: "x", imageId: "y", composeFiles: [], takenAt: "", mounts, notBackedUp: [], dump: null });

    const damage = () => {
      writeFileSync(path.join(data, "sub/-odd name\n"), "two");
      writeFileSync(path.join(data, "later"), "x");
      writeFileSync(single, "changed");
    };
    damage();
    await restoreMounts(folder, log);
    expect(readFileSync(path.join(data, "sub/-odd name\n"), "utf8")).toBe("one");
    expect(execFileSync("find", [data, "-printf", "%P|%m|%y\\0"], { encoding: "utf8" })).toContain("sub/-odd name\n|640|f");
    expect(execFileSync("ls", [data], { encoding: "utf8" })).toBe("link\nsub\n");
    expect(readFileSync(single, "utf8")).toBe("setting");
    execFileSync("sha256sum", ["--check", "--quiet", "SHA256SUMS"], { cwd: folder });

    damage();
    writeFileSync(path.join(folder, mounts[1]!.file), "broken");
    await expect(restoreMounts(folder, log)).rejects.toThrow(/damaged/);
    expect(readFileSync(path.join(data, "later"), "utf8")).toBe("x");
  });

  it("keeps the newest three, and only touches its own folders", () => {
    const make = (name: string, files: string[]) => {
      mkdirSync(path.join(dir, "app", name), { recursive: true });
      for (const file of files) writeFileSync(path.join(dir, "app", name, file), "");
    };
    for (const n of ["1", "2", "4", "5"]) make(n, [".made-by-nexus-host", "VERIFIED"]);
    make("3", [".made-by-nexus-host"]); // cut off
    make("0", ["VERIFIED"]); // somebody else's
    expect(rotateBackups(dir, "app", 3).sort()).toEqual(["1", "3"]);
  });
});

describe("jobs", () => {
  it("only one at a time; a finished one's lock is taken over", () => {
    const store = new JobStore(dir);
    const first = store.create("check", null);
    if (!("job" in first)) throw new Error("no job");
    expect(store.create("reboot", null)).toEqual({ busy: first.job.id });
    expect(new JobStore(dir).create("reboot", null)).toEqual({ busy: first.job.id });
    store.finish(first.job, "succeeded", null);
    const second = store.create("container_update_all", null, { items: ["a"] });
    expect("job" in second && publicJob(second.job)).toMatchObject({ kind: "container_update_all", status: "queued", items: [{ name: "a", status: "queued", error: null }] });
    expect("job" in second && Object.keys(publicJob(second.job))).not.toContain("pid");
    // A crash between "finished" and "lock removed":
    writeFileSync(path.join(dir, "active"), first.job.id);
    expect("job" in store.create("check", null)).toBe(true);
  });
  it("ids that are not ids find nothing", () => {
    for (const id of ["../../etc", "", "x"]) expect(new JobStore(dir).get(id)).toBeNull();
  });
  it("keeps the last 50", () => {
    const store = new JobStore(dir);
    for (let i = 0; i < 53; i++) {
      const created = store.create("check", null);
      if ("job" in created) store.finish(created.job, "succeeded", null);
    }
    expect(store.list(Infinity)).toHaveLength(50);
  });
  it("a reboot is done once the machine started again; anything else was interrupted", () => {
    expect(afterProcessGone({ kind: "reboot", bootId: "a" }, "b")).toBe("succeeded");
    expect(afterProcessGone({ kind: "reboot", bootId: "a" }, "a")).toBe("interrupted");
    expect(afterProcessGone({ kind: "container_update", bootId: "a" }, "b")).toBe("interrupted");
  });
  it("hides secrets, also one that arrives in two pieces, and reads on from an offset", () => {
    const store = new JobStore(dir);
    const created = store.create("check", null);
    if (!("job" in created)) throw new Error("no job");
    const { id } = created.job;
    const log = new JobLog(path.join(store.folder(id), "log.txt"));
    log.hide(["hunter2-secret", "on"]);
    log.write("password is hunter2-");
    log.write("secret, on שלום\n");
    const first = store.readLog(id, 0);
    expect(first.log).toBe("  password is ***, on שלום\n");
    expect(store.readLog(id, first.logOffset)).toEqual({ log: "", logOffset: first.logOffset });
    log.line("more");
    expect(store.readLog(id, first.logOffset).log).toMatch(/ more\n$/);
    expect(store.readLog(id, 1e9).log).toBe("");
  });
  it("never cuts a character in half", () => {
    const text = Buffer.from("aש");
    expect(wholeCharacters(text)).toBe(3);
    expect(wholeCharacters(text.subarray(0, 2))).toBe(1);
    expect(wholeCharacters(Buffer.alloc(0))).toBe(0);
  });
});

it("secretsOf picks by name", () => expect(secretsOf(["TZ=Asia/Jerusalem", "DB_PASSWORD=pw", "API_KEY=k", "PATH=/bin"])).toEqual(["pw", "k"]));

it("acceptedWarnings takes nothing but the known list", () => {
  expect(acceptedWarnings({ acceptWarnings: ["compose_changed"] })).toEqual(["compose_changed"]);
  for (const bad of [undefined, null, [], {}, { acceptWarnings: "x" }, { acceptWarnings: ["x"] }, { acceptWarnings: [], extra: 1 }, { acceptWarnings: Array(11).fill("compose_changed") }]) expect(() => acceptedWarnings(bad)).toThrow();
});

it("the wait for health follows the image, within limits", () => {
  const limits = { healthTimeoutSec: 180, healthMaxSec: 600 };
  expect(healthTimeoutMs(limits, null)).toBe(190_000); // 3 x (30 + 30) + 10
  expect(healthTimeoutMs(limits, { StartPeriod: 300e9, Interval: 30e9, Timeout: 5e9, Retries: 2 })).toBe(380_000);
  expect(healthTimeoutMs(limits, { StartPeriod: 3600e9 })).toBe(600_000);
});

it("deployTag uses the same form as the backups", () => expect(deployTag(new Date(2026, 0, 5, 7, 9))).toBe("deploy-20260105-0709"));

describe("registry", () => {
  const digest = `sha256:${"a".repeat(64)}`;
  const blob = `sha256:${"b".repeat(64)}`;
  const ref = { registry: "reg.example", repository: "a/b", tag: "1" };
  type Seen = { url: string; auth: string | null };
  const client = (answers: (url: string, auth: string | null) => Response, seen: Seen[] = []) =>
    new RegistryClient(ref, { insecureRegistries: [] }, (async (url: URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization");
      seen.push({ url: String(url), auth });
      return answers(String(url), auth);
    }) as typeof fetch);

  it("logs in anonymously and does not send the token to the download host", async () => {
    const seen: Seen[] = [];
    const c = client((url, auth) => {
      if (url.startsWith("https://auth.example/")) return Response.json({ token: "T" });
      if (url.startsWith("https://cdn.example/")) return Response.json({ config: { Env: ["PG_MAJOR=17"], Labels: { v: "1" } } });
      if (!auth) return new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="https://auth.example/token",service="s"' } });
      if (url.includes("/blobs/")) return new Response(null, { status: 307, headers: { location: "https://cdn.example/x" } });
      return Response.json({ config: { digest: blob } }, { headers: { "docker-content-digest": digest } });
    }, seen);
    expect(await c.digest()).toBe(digest);
    expect(await c.describe(digest)).toEqual({ digest, env: ["PG_MAJOR=17"], labels: { v: "1" } });
    expect(seen.find((s) => s.url.startsWith("https://cdn.example/"))!.auth).toBeNull();
  });
  it("does not follow a redirect off https", async () => {
    await expect(client(() => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } })).digest()).rejects.toThrow(/https/);
  });
});
