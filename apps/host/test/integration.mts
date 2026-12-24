import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createServer } from "node:net";
import path from "node:path";
import { request as hostRequest } from "node:http";

const work = process.argv[2]!;
const PREFIX = "nexus-hosttest-it";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const inspect = (name: string, format: string) => docker("inspect", "--format", format, name);
const started = Date.now();
const say = (text: string) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(3)}s  ${text}`);

const port = await new Promise<number>((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)); });
});
const registry = `127.0.0.1:${port}`;
writeFileSync(path.join(work, "port"), String(port));

// ---- images: v1 and v2 work; v3 destroys the data and never becomes healthy ----
const SECRET = "hunter2-very-secret";
function image(name: string, version: string, script: string) {
  const dir = path.join(work, "build");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  writeFileSync(path.join(dir, "app.sh"), `#!/bin/sh\ntrap 'exit 0' TERM\n${script}\nwhile :; do sleep 0.2; done\n`);
  writeFileSync(path.join(dir, "Dockerfile"), `FROM alpine:3\nLABEL org.opencontainers.image.version=${version}\nCOPY app.sh /app.sh\nHEALTHCHECK --interval=1s --timeout=1s --retries=2 CMD test -f /tmp/ok\nCMD ["sh","/app.sh"]\n`);
  publish(name, (tag) => docker("build", "-q", "-t", tag, dir));
}
/** Like a release by somebody else: the registry has the new image, this machine's tag still has the old one. */
function publish(name: string, build: (tag: string) => void) {
  const tag = `${registry}/${name}`;
  let before: string | null = null;
  try { before = docker("image", "inspect", "--format", "{{.Id}}", tag); } catch { /* first version */ }
  build(tag);
  docker("push", "-q", tag);
  if (before) docker("tag", before, tag);
}
const good = "[ -f /data/precious ] || echo original > /data/precious; echo boot >> /data/boots; touch /tmp/ok";
const bad = "rm -f /data/precious; echo wrecked > /data/junk";
docker("run", "-d", "--name", `${PREFIX}-registry`, "-p", `127.0.0.1:${port}:5000`, "registry:2");
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://${registry}/v2/`)).ok) break; } catch { /* not up yet */ }
  if (i > 50) throw new Error("registry did not start");
  await sleep(200);
}
const pushPostgres = (from: string, version: string) =>
  publish("postgres:stable", (tag) => execFileSync("docker", ["build", "-q", "-t", tag, "-"], { input: `FROM ${from}\nLABEL org.opencontainers.image.version=${version}\n`, stdio: ["pipe", "ignore", "pipe"] }));
image("app:stable", "1.0.0", good);
image("side:stable", "1.0.0", good);
pushPostgres("postgres:16-alpine", "16-a");

// ---- the containers under test ----
const stack = path.join(work, "stack");
for (const dir of ["app", "pg", "idle"]) mkdirSync(path.join(stack, dir), { recursive: true });
const composeFile = path.join(stack, "compose.yaml");
const yaml = (extra = "") => `name: ${PREFIX}
services:
  app:
    image: ${registry}/app:stable
    container_name: ${PREFIX}-app
    user: "1000:1000"
    restart: unless-stopped
    environment: { APP_PASSWORD: ${SECRET}${extra} }
    volumes: ["./app:/data"]
  side:
    image: ${registry}/side:stable
    container_name: ${PREFIX}-side
    network_mode: service:app
    tmpfs: ["/data"]
  idle:
    image: ${registry}/app:stable
    container_name: ${PREFIX}-idle
    user: "1000:1000"
    volumes: ["./idle:/data"]
  pg:
    image: ${registry}/postgres:stable
    container_name: ${PREFIX}-pg
    user: "1000:1000"
    environment: { POSTGRES_PASSWORD: ${SECRET} }
    volumes: ["./pg:/var/lib/postgresql/data"]
    healthcheck: { test: ["CMD", "pg_isready", "-U", "postgres"], interval: 1s, timeout: 2s, retries: 10 }
`;
writeFileSync(composeFile, yaml());
const up = (...args: string[]) => execFileSync("docker", ["compose", "-f", composeFile, "up", "-d", ...args], { stdio: "pipe", env: { PATH: process.env.PATH!, HOME: process.env.HOME! } });
up("--wait");
docker("stop", "-t", "2", `${PREFIX}-idle`);
const sql = (query: string) => docker("exec", `${PREFIX}-pg`, "psql", "-U", "postgres", "-tAc", query);
sql("create table t as select 'kept' as v");

// ---- the service, as this user ----
const socketPath = path.join(work, "run", "s.sock");
const configFile = path.join(work, "config.json");
const backups = path.join(work, "backups");
writeFileSync(configFile, JSON.stringify({
  socketPath, socketGid: null, stateDir: path.join(work, "state"), backupDir: backups, dryRunHost: true, onlyContainers: PREFIX,
  insecureRegistries: [registry], healthTimeoutSec: 8, healthMaxSec: 60, stableSec: 2, jobRunner: "process",
}));
let service: ReturnType<typeof spawn>;
async function startService() {
  const out = openSync(path.join(work, "service.log"), "a");
  service = spawn(process.execPath, [path.join(import.meta.dirname, "../src/main.ts"), "serve"], { env: { PATH: process.env.PATH!, HOME: process.env.HOME!, NEXUS_HOST_CONFIG: configFile }, stdio: ["ignore", out, out] });
  writeFileSync(path.join(work, "service.pid"), String(service.pid));
  for (let i = 0; i < 100; i++) {
    if (await call("GET", "/jobs").then((r) => r.status === 200, () => false)) return;
    await sleep(100);
  }
  throw new Error(readFileSync(path.join(work, "service.log"), "utf8"));
}
function call(method: string, url: string, body?: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const r = hostRequest({ socketPath, method, path: url, headers: { "Content-Type": "application/json" } }, (res: http.IncomingMessage) => {
      let text = "";
      res.on("data", (c) => (text += c)).on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
    });
    r.on("error", reject);
    r.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}
async function wait(id: string, show = true) {
  for (;;) {
    const { body } = await call("GET", `/jobs/${id}`);
    if (!["queued", "running"].includes(body.job.status)) {
      if (show) console.log(body.log.replace(/^/gm, "        | ").trimEnd());
      return body as { job: any; log: string };
    }
    await sleep(200);
  }
}
async function job(url: string, body?: unknown, show = true) {
  const reply = await call("POST", url, body);
  assert.equal(reply.status, 202, JSON.stringify(reply));
  return wait(reply.body.jobId, show);
}
const container = async (name: string) => (await call("GET", "/updates")).body.containers.find((c: any) => c.name === `${PREFIX}-${name}`);
const update = (name: string, accept: string[] = [], show = true) => job(`/updates/containers/${PREFIX}-${name}`, { acceptWarnings: accept }, show);
const file = (name: string) => readFileSync(path.join(stack, name), "utf8").trim();

await startService();
say("service started");
// The service checks by itself at first start.
await wait((await call("GET", "/jobs")).body.jobs[0].id, false);
assert.equal((await container("app")).status, "current");
assert.equal((await call("POST", `/updates/containers/${PREFIX}-app`, { acceptWarnings: ["restarts_dependents"] })).body.error, "up_to_date");

say("1. bad requests are refused");
assert.equal((await call("GET", "/updates/containers/..%2f..%2fetc")).status, 404);
assert.equal((await call("GET", "/updates/containers/--help")).status, 404);
assert.equal((await call("POST", "/updates/containers/jellyfin", { acceptWarnings: [] })).status, 404, "a container outside the prefix does not exist");
assert.equal((await call("POST", `/updates/containers/${PREFIX}-app`, { acceptWarnings: ["x"] })).status, 400);
assert.equal((await call("POST", `/updates/containers/${PREFIX}-app`, { acceptWarnings: [], command: "id" })).status, 400);
assert.equal((await call("POST", `/updates/containers/${PREFIX}-app`, "x".repeat(5000))).status, 413);
assert.equal((await call("POST", "/exec", { command: "id" })).status, 404);

say("2. a good update keeps the data, moves the container that shares its network, and leaves a stopped one stopped");
image("app:stable", "2.0.0", good);
await job("/updates/check", undefined, false);
let state = await container("app");
assert.deepEqual([state.status, state.currentVersion, state.newVersion, state.blocked, state.warnings], ["available", "1.0.0", "2.0.0", null, ["restarts_dependents"]]);
const refused = await call("POST", `/updates/containers/${PREFIX}-app`, { acceptWarnings: [] });
assert.deepEqual([refused.status, refused.body.error], [409, "warnings_not_accepted"]);
let result = await update("app", ["restarts_dependents"]);
assert.equal(result.job.status, "succeeded");
assert.equal((await container("app")).currentVersion, "2.0.0");
assert.equal(file("app/precious"), "original");
assert.equal(inspect(`${PREFIX}-side`, "{{.HostConfig.NetworkMode}}"), `container:${inspect(`${PREFIX}-app`, "{{.Id}}")}`);
result = await update("idle", [], false);
assert.equal(result.job.status, "succeeded");
assert.equal(inspect(`${PREFIX}-idle`, "{{.State.Status}}"), "created");
assert.equal((await container("idle")).currentVersion, "2.0.0");

say("3. an image that wrecks the data and fails its health check is rolled back, data included");
image("app:stable", "3.0.0", bad);
await job("/updates/check", undefined, false);
result = await update("app", ["restarts_dependents"]);
assert.deepEqual([result.job.status, result.job.error], ["rolled_back", "health_check_failed"]);
assert.equal(file("app/precious"), "original");
assert.equal(existsSync(path.join(stack, "app/junk")), false);
assert.equal(inspect(`${PREFIX}-app`, "{{.State.Health.Status}}"), "healthy");
state = await container("app");
assert.deepEqual([state.status, state.currentVersion, state.newVersion], ["available", "2.0.0", "3.0.0"]);

say("4. a job killed half-way is undone when the service looks again");
let id = (await call("POST", `/updates/containers/${PREFIX}-app`, { acceptWarnings: ["restarts_dependents"] })).body.jobId;
assert.equal((await call("POST", "/updates/check")).body.error, "busy");
for (let step = ""; step !== "health_check"; await sleep(50)) step = (await call("GET", `/jobs/${id}`)).body.job.step;
service!.kill("SIGKILL");
process.kill(JSON.parse(readFileSync(path.join(work, "state/jobs", id, "job.json"), "utf8")).pid, "SIGKILL");
await sleep(500);
assert.equal(existsSync(path.join(stack, "app/precious")), false, "the new version had already destroyed the data");
await startService();
result = await wait(id);
assert.equal(result.job.status, "interrupted");
assert.equal(file("app/precious"), "original");
assert.equal(inspect(`${PREFIX}-app`, "{{.State.Status}}"), "running");

say("5. Postgres: another major version is refused, before and inside the job");
pushPostgres("postgres:17-alpine", "17-a");
const pgId = inspect(`${PREFIX}-pg`, "{{.Id}}");
rmSync(path.join(work, "state/cache.json"));
result = await update("pg");
assert.deepEqual([result.job.status, result.job.error], ["failed", "database_major"]);
await job("/updates/check", undefined, false);
const major = await call("POST", `/updates/containers/${PREFIX}-pg`, { acceptWarnings: [] });
assert.deepEqual([major.status, major.body], [409, { error: "blocked", reason: "database_major" }]);
assert.equal(inspect(`${PREFIX}-pg`, "{{.Id}}"), pgId, "the same container still runs");
assert.equal(docker("image", "inspect", "--format", "{{.Id}}", `${registry}/postgres:stable`), inspect(`${PREFIX}-pg`, "{{.Image}}"), "the tag points to the old image again");

say("6. Postgres: the same major version is updated, with a dump");
pushPostgres("postgres:16-alpine", "16-b");
await job("/updates/check", undefined, false);
result = await update("pg");
assert.equal(result.job.status, "succeeded");
assert.equal(sql("select v from t"), "kept");
const pgBackup = path.join(backups, `${PREFIX}-pg`, readdirSync(path.join(backups, `${PREFIX}-pg`)).at(-1)!);
assert.match(readFileSync(path.join(pgBackup, "dump.sql"), "utf8"), /kept/);

say("7. an edited Compose file must be accepted; update all skips what needs a confirmation");
writeFileSync(composeFile, yaml(", EDITED: yes-really"));
image("app:stable", "4.0.0", good);
image("side:stable", "4.0.0", good);
await job("/updates/check", undefined, false);
assert.ok((await call("GET", `/updates/containers/${PREFIX}-app`)).body.container.warnings.includes("compose_changed"));
result = await job("/updates/all");
// "side" shares a network: Compose hashes it with the other container's id filled in, so its hash can never be
// compared and it always asks for a confirmation.
assert.deepEqual(result.job.items.map((i: any) => [i.name, i.status]), [[`${PREFIX}-idle`, "succeeded"], [`${PREFIX}-side`, "skipped"]]);
assert.equal((await container("app")).currentVersion, "2.0.0");

say("8. host actions are only simulated here");
for (const url of ["/updates/components/docker", "/updates/debian", "/power/reboot"]) {
  const reply = await call("POST", url);
  if (reply.status === 409) { assert.equal(reply.body.error, "up_to_date"); continue; }
  result = await wait(reply.body.jobId, false);
  assert.equal(result.job.status, "succeeded");
  assert.match(result.log, /\[dry run\]/);
}

say("9. three backups at most, no secret in any log, no helper tag left");
assert.ok(readdirSync(path.join(backups, `${PREFIX}-app`)).length <= 3);
const logs = readdirSync(path.join(work, "state/jobs")).map((j) => { try { return readFileSync(path.join(work, "state/jobs", j, "log.txt"), "utf8"); } catch { return ""; } }).join("") + readFileSync(path.join(work, "service.log"), "utf8");
assert.equal(logs.includes(SECRET), false);
const tags = docker("image", "ls", "--format", "{{.Tag}}", "nexus-host-rollback");
for (const j of readdirSync(path.join(work, "state/jobs"))) assert.equal(tags.includes(j), false, `helper tag of ${j} is left`);
say("ALL PASSED");
// The service is still running and would keep this process alive; integration.sh stops it and cleans up.
process.exit(0);
