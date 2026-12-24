import { existsSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startFakeDocker, type FakeDocker } from "../../packages/core/src/testing/fake-docker";
import { BASE_URL, Client, connect, PASSWORD, seedUser, signIn } from "./helpers";

/** The /server update, power, job and live routes, with a fake host service behind the socket. */
const db = connect();
const SOCKET = process.env.API_TEST_HOST_SOCKET!;
const JOB = "11111111-2222-4333-8444-555555555555";
let admin: Client;
let adminId: string;
let member: Client;
let docker: FakeDocker;
let host: Server | null = null;
let asked: { method: string; url: string; body: string }[] = [];

async function startHost(answer: { status: number; body: unknown }) {
  asked = [];
  host = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    asked.push({ method: request.method!, url: request.url!, body });
    response.writeHead(answer.status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer.body));
  });
  rmSync(SOCKET, { force: true });
  await new Promise<void>((resolve) => host!.listen(SOCKET, resolve));
}
const lastAudit = async (action: string) =>
  (await db.pool.query<{ target: string | null; meta: unknown }>("select target, meta from audit_log where action = $1 and actor_id = $2 order by id desc limit 1", [action, adminId])).rows[0];

beforeAll(async () => {
  const user = await seedUser(db.db, "HostAdmin", "admin");
  adminId = user.id;
  admin = await signIn(user.email);
  member = await signIn((await seedUser(db.db, "HostMember")).email);
  docker = await startFakeDocker(3203, [{ name: "demo", lines: [] }]);
});
afterEach(async () => {
  if (host) await new Promise((resolve) => host!.close(resolve));
  host = null;
});
afterAll(async () => {
  await docker?.close();
  await db.pool.end();
});

const GETS = ["", "/history", "/breakdown?range=1h", "/live", "/live?container=demo", "/containers/demo/logs", "/updates", "/updates/containers/demo", "/jobs", `/jobs/${JOB}`];
const POSTS = ["/containers/demo/restart", "/updates/check", "/updates/all", "/updates/containers/demo", "/updates/components/docker", "/updates/debian", "/power/reboot", "/power/shutdown"];

describe("who may", () => {
  it("a member gets 403 forbidden on every /server route and nothing reaches the host; signed out is 401", async () => {
    await startHost({ status: 202, body: { jobId: JOB } });
    for (const [method, paths] of [["GET", GETS], ["POST", POSTS]] as const) {
      for (const path of paths) {
        const body = method === "POST" ? { password: PASSWORD, acceptWarnings: [] } : undefined;
        const reply = await member.request(method, `/api/v1/server${path}`, body);
        expect([reply.status, reply.body], path).toEqual([403, { error: "forbidden" }]);
        expect((await new Client().request(method, `/api/v1/server${path}`, body)).status, path).toBe(401);
      }
    }
    expect(asked).toEqual([]);
  });
});

describe("without the host service", () => {
  it("the lists still answer 200, everything else 503, and the attempt is audited", async () => {
    expect(existsSync(SOCKET)).toBe(false);
    const updates = await admin.get("/api/v1/server/updates");
    expect(updates.status).toBe(200);
    expect(updates.body).toEqual({ host: { available: false, version: null, dryRun: false }, checkedAt: null, containers: [], components: [], debian: null, activeJob: null });
    expect((await admin.get("/api/v1/server/jobs")).body).toEqual({ jobs: [] });
    for (const reply of [await admin.get(`/api/v1/server/jobs/${JOB}`), await admin.get("/api/v1/server/updates/containers/demo"), await admin.post("/api/v1/server/updates/check"), await admin.post("/api/v1/server/power/reboot", { password: PASSWORD })]) {
      expect([reply.status, reply.body]).toEqual([503, { error: "host_unavailable" }]);
    }
    expect((await lastAudit("server.power"))!.meta).toEqual({ result: "host_unavailable" });
  });
});

describe("with the host service", () => {
  it("passes a container update on and audits it", async () => {
    await startHost({ status: 202, body: { jobId: JOB } });
    const reply = await admin.post("/api/v1/server/updates/containers/demo", { acceptWarnings: ["compose_changed"] });
    expect([reply.status, reply.body]).toEqual([202, { jobId: JOB }]);
    expect(asked).toEqual([{ method: "POST", url: "/updates/containers/demo", body: '{"acceptWarnings":["compose_changed"]}' }]);
    expect(await lastAudit("server.update_container")).toMatchObject({ target: "container:demo", meta: { result: "started", jobId: JOB, acceptedWarnings: "compose_changed" } });
  });

  it("passes refusals on (409) and audits them", async () => {
    await startHost({ status: 409, body: { error: "busy", jobId: JOB } });
    const reply = await admin.post("/api/v1/server/updates/debian");
    expect([reply.status, reply.body]).toEqual([409, { error: "busy", jobId: JOB }]);
    expect((await lastAudit("server.debian_upgrade"))!.meta).toEqual({ result: "busy" });
  });

  it("checks input before asking the host", async () => {
    await startHost({ status: 202, body: { jobId: JOB } });
    expect((await admin.post("/api/v1/server/updates/containers/demo", { acceptWarnings: ["rm -rf"] })).status).toBe(400);
    expect((await admin.post("/api/v1/server/updates/containers/demo", { acceptWarnings: [], command: "id" })).status).toBe(400);
    expect((await admin.post("/api/v1/server/updates/components/bash")).status).toBe(404);
    expect((await admin.post("/api/v1/server/power/halt", { password: PASSWORD })).status).toBe(404);
    expect((await admin.post("/api/v1/server/power/reboot", {})).status).toBe(400);
    expect((await lastAudit("server.power"))!.meta).toEqual({ result: "invalid_body" });
    for (const name of ["a%00b", "..%2Fx", "-rf", "a%20b", "$(id)", "x".repeat(300)]) {
      expect((await admin.get(`/api/v1/server/updates/containers/${name}`)).status, name).toBe(404);
      expect((await admin.post(`/api/v1/server/updates/containers/${name}`, { acceptWarnings: [] })).status, name).toBe(404);
      expect((await admin.post(`/api/v1/server/containers/${name}/restart`)).status, name).toBe(404);
    }
    expect((await admin.get("/api/v1/server/jobs/not-an-id")).status).toBe(404);
    expect((await admin.get(`/api/v1/server/jobs/${JOB}?after=-1`)).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it("job log: the offset is passed on", async () => {
    await startHost({ status: 200, body: { job: {}, log: "x", logOffset: 5 } });
    expect((await admin.get(`/api/v1/server/jobs/${JOB}?after=4`)).status).toBe(200);
    expect(asked[0]!.url).toBe(`/jobs/${JOB}?after=4`);
  });

  it("power needs the right password; wrong ones are audited and then locked out", async () => {
    await startHost({ status: 202, body: { jobId: JOB } });
    expect((await admin.post("/api/v1/server/power/reboot", { password: PASSWORD })).status).toBe(202);
    expect(asked).toHaveLength(1);
    for (let i = 0; i < 5; i++) {
      const reply = await admin.post("/api/v1/server/power/shutdown", { password: "wrong" });
      expect([reply.status, reply.body]).toEqual([403, { error: "wrong_password" }]);
    }
    expect(await lastAudit("server.power")).toMatchObject({ target: "shutdown", meta: { result: "wrong_password" } });
    // Even the right password now has to wait.
    const locked = await admin.post("/api/v1/server/power/shutdown", { password: PASSWORD });
    expect([locked.status, locked.body]).toEqual([429, { error: "too_many_attempts" }]);
    expect(asked).toHaveLength(1);
  });
});

describe("live readings", () => {
  const listen = async (path: string, until: (text: string) => boolean) => {
    const abort = new AbortController();
    const response = await fetch(`${BASE_URL}/api/v1/server/live${path}`, { headers: { Cookie: admin.cookie, "x-forwarded-for": admin.ip }, signal: abort.signal });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      text += decoder.decode(chunk, { stream: true });
      if (until(text)) break;
    }
    abort.abort();
    return text;
  };
  const events = (text: string, name: string) => [...text.matchAll(new RegExp(`event: ${name}\\ndata: (.*)\\n\\n`, "g"))].map((m) => JSON.parse(m[1]!));

  it("host: history first, then samples; the next watcher gets the earlier points", async () => {
    const text = await listen("", (t) => events(t, "sample").length >= 2);
    expect(events(text, "history")).toEqual([{ points: [] }]);
    const [first, second] = events(text, "sample");
    expect(first).toEqual({ t: expect.any(Number), cpu: expect.any(Number), mem: expect.any(Number) });
    expect(second.t - first.t).toBeGreaterThan(1500);
    const again = await listen("", (t) => events(t, "history").length === 1);
    expect(events(again, "history")[0].points.slice(0, 2)).toEqual([first, second]);
  });
  it("one container, by name; unknown and malformed names are refused", async () => {
    const [sample] = events(await listen("?container=demo", (t) => events(t, "sample").length >= 1), "sample");
    // The fake adds one core's worth of time between two readings.
    expect(sample).toEqual({ t: expect.any(Number), cpu: 100, mem: 1000 });
    expect((await admin.get("/api/v1/server/live?container=nope")).status).toBe(404);
    expect((await admin.get("/api/v1/server/live?container=..%2Fx")).status).toBe(400);
  });
});
