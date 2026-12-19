import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeDocker, type FakeDocker } from "../../packages/core/src/testing/fake-docker";
import { Client, connect, seedUser, signIn } from "./helpers";

/** GET /server/containers/{name}/logs against a fake Docker API. */
const db = connect();
let fake: FakeDocker;
let admin: Client;
let member: Client;

beforeAll(async () => {
  const lines = Array.from({ length: 1200 }, (_, i) => `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}Z line ${i}`);
  fake = await startFakeDocker(3203, [
    { name: "demo", lines: [...lines, "err:2026-01-01T00:00:00Z oops"] },
    { name: "tty-box", tty: true, lines: ["plain line"] },
  ]);
  admin = await signIn((await seedUser(db.db, "LogAdmin", "admin")).email);
  member = await signIn((await seedUser(db.db, "LogMember")).email);
});
afterAll(async () => {
  await fake?.close();
  await db.pool.end();
});

describe("container logs", () => {
  it("is admin only", async () => {
    expect((await new Client().get("/api/v1/server/containers/demo/logs")).status).toBe(401);
    expect((await member.get("/api/v1/server/containers/demo/logs")).status).toBe(404);
  });

  it("returns demultiplexed text, both streams, with timestamps asked for", async () => {
    const reply = await admin.get("/api/v1/server/containers/demo/logs?tail=5&follow=false");
    expect(reply.status).toBe(200);
    expect(reply.headers.get("content-type")).toContain("text/plain");
    expect(reply.body).toBe("2026-01-01T00:00:00Z line 1196\n2026-01-01T00:00:00Z line 1197\n2026-01-01T00:00:00Z line 1198\n2026-01-01T00:00:00Z line 1199\n2026-01-01T00:00:00Z oops\n".replace(/T00:00:00Z line (\d+)/g, (_m, n) => `T00:00:${String(Number(n) % 60).padStart(2, "0")}Z line ${n}`));
    expect(fake.lastLogsQuery?.get("timestamps")).toBe("true");
    expect(fake.lastLogsQuery?.get("stdout")).toBe("true");
    expect(fake.lastLogsQuery?.get("stderr")).toBe("true");
  });

  it("caps the tail at 1000 and defaults to 300", async () => {
    await admin.get("/api/v1/server/containers/demo/logs?tail=999999");
    expect(fake.lastLogsQuery?.get("tail")).toBe("1000");
    await admin.get("/api/v1/server/containers/demo/logs");
    expect(fake.lastLogsQuery?.get("tail")).toBe("300");
    await admin.get("/api/v1/server/containers/demo/logs?tail=abc");
    expect(fake.lastLogsQuery?.get("tail")).toBe("300");
  });

  it("passes TTY output through untouched", async () => {
    expect((await admin.get("/api/v1/server/containers/tty-box/logs")).body).toBe("plain line\n");
  });

  it("answers 404 for an unknown or malformed name", async () => {
    expect((await admin.get("/api/v1/server/containers/nope/logs")).status).toBe(404);
    expect((await admin.get("/api/v1/server/containers/..%2Fetc/logs")).status).toBe(404);
  });
});
