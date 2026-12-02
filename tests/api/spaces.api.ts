import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, connect, seedUser, signIn } from "./helpers";

/** Custom spaces over real HTTP: privacy between users, per-block authorisation, versioning. */
const db = connect();
let alice: Client;
let bob: Client;
let bobId: string;
const aliceInstance: Record<string, string> = {};
const bobInstance: Record<string, string> = {};

const layout = (...blocks: unknown[]) => ({ schemaVersion: 1, columns: 12, blocks });
const shopping = (id: string, instanceId: string, y = 0) => ({ id, type: "shopping.list", grid: { x: 0, y, w: 6, h: 3 }, source: { instanceId } });

beforeAll(async () => {
  const a = await seedUser(db.db, "SpacesAlice");
  const b = await seedUser(db.db, "SpacesBob");
  bobId = b.id;
  alice = await signIn(a.email);
  bob = await signIn(b.email);
  for (const i of (await alice.get("/api/v1/instances")).body.own as { id: string; module: string }[]) aliceInstance[i.module] = i.id;
  for (const i of (await bob.get("/api/v1/instances")).body.own as { id: string; module: string }[]) bobInstance[i.module] = i.id;
}, 120_000);

afterAll(async () => {
  await db.pool.end();
});

describe("signed out", () => {
  it("answers 401", async () => {
    const anonymous = new Client();
    expect((await anonymous.get("/api/v1/spaces")).status).toBe(401);
    expect((await anonymous.post("/api/v1/widgets/data", { blocks: [] })).status).toBe(401);
  });
});

describe("another user's space", () => {
  let id: string;
  beforeAll(async () => {
    const created = await alice.post("/api/v1/spaces", { name: "Alice home", layout: layout(shopping("a", aliceInstance.shopping!)) });
    expect(created.status).toBe(201);
    id = created.body.id;
  });

  it("is invisible: 404 on GET, PUT, DELETE and versions", async () => {
    expect((await bob.get(`/api/v1/spaces/${id}`)).status).toBe(404);
    expect((await bob.put(`/api/v1/spaces/${id}`, { baseVersion: 1, layout: layout() })).status).toBe(404);
    expect((await bob.get(`/api/v1/spaces/${id}/versions`)).status).toBe(404);
    expect((await bob.delete(`/api/v1/spaces/${id}`)).status).toBe(404);
    expect((await bob.get("/api/v1/spaces")).body.spaces).toEqual([]);
    // Still intact for the owner.
    expect((await alice.get(`/api/v1/spaces/${id}`)).body.layout.blocks).toHaveLength(1);
  });

  it("cannot be used as a source of someone else's blocks (400 invalid_source)", async () => {
    const reply = await bob.post("/api/v1/spaces", { name: "Bob", layout: layout(shopping("a", aliceInstance.shopping!)) });
    expect(reply).toMatchObject({ status: 400, body: { error: "invalid_source" } });
  });
});

describe("versions", () => {
  it("saves, lists, restores and answers 409 on a stale save", async () => {
    const created = await alice.post("/api/v1/spaces", { name: "Versions" });
    const id = created.body.id;
    expect(created.body).toMatchObject({ version: 1, currentVersion: 1, layout: { blocks: [] } });

    const saved = await alice.put(`/api/v1/spaces/${id}`, { baseVersion: 1, layout: layout(shopping("a", aliceInstance.shopping!)) });
    expect(saved).toMatchObject({ status: 200, body: { currentVersion: 2 } });

    const stale = await alice.put(`/api/v1/spaces/${id}`, { baseVersion: 1, layout: layout() });
    expect(stale).toMatchObject({ status: 409, body: { error: "version_conflict" } });

    const old = await alice.get(`/api/v1/spaces/${id}?version=1`);
    expect(old.body).toMatchObject({ version: 1, currentVersion: 2, layout: { blocks: [] } });
    const restored = await alice.put(`/api/v1/spaces/${id}`, { baseVersion: 2, layout: old.body.layout });
    expect(restored.body.currentVersion).toBe(3);
    expect((await alice.get(`/api/v1/spaces/${id}/versions`)).body.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
  });

  it("rejects invalid layouts with only an error code", async () => {
    const id = (await alice.post("/api/v1/spaces", { name: "Invalid" })).body.id;
    const overlap = layout(shopping("a", aliceInstance.shopping!), shopping("b", aliceInstance.shopping!));
    expect(await alice.put(`/api/v1/spaces/${id}`, { baseVersion: 1, layout: overlap })).toMatchObject({ status: 400, body: { error: "invalid_layout" } });
    expect((await alice.put(`/api/v1/spaces/${id}`, { baseVersion: 1 })).status).toBe(400);
  });

  it("deletes", async () => {
    const id = (await alice.post("/api/v1/spaces", { name: "Temp" })).body.id;
    expect((await alice.delete(`/api/v1/spaces/${id}`)).status).toBe(204);
    expect((await alice.get(`/api/v1/spaces/${id}`)).status).toBe(404);
  });
});

describe("POST /widgets/data", () => {
  it("authorises each block separately", async () => {
    await alice.post("/api/v1/shopping/items", { name: "alice-only-eggs" });
    const reply = await bob.post("/api/v1/widgets/data", {
      blocks: [
        shopping("mine", bobInstance.shopping!),
        shopping("alices", aliceInstance.shopping!, 3),
        { id: "h", type: "heading", grid: { x: 0, y: 6, w: 4, h: 1 }, config: { text: "Hi" } },
        { id: "future", type: "weather.now", grid: { x: 0, y: 7, w: 1, h: 1 } },
        { id: "host", type: "server.stats", grid: { x: 0, y: 8, w: 4, h: 2 } },
      ],
    });
    expect(reply.status).toBe(200);
    const data = reply.body.data;
    expect(data.mine).toMatchObject({ type: "shopping.list", permission: "owner" });
    expect(data.alices).toEqual({ type: "shopping.list", error: "not_found" });
    expect(JSON.stringify(reply.body)).not.toContain("alice-only-eggs");
    expect(data.h).toEqual({ type: "heading", data: {} });
    expect(data.future).toEqual({ type: "weather.now", error: "unsupported" });
    expect(data.host).toEqual({ type: "server.stats", error: "not_found" });
  });

  it("shows a shared instance with the share's permission, until it is revoked", async () => {
    const share = await alice.post(`/api/v1/instances/${aliceInstance.calendar}/shares`, { granteeId: bobId, permission: "view" });
    expect(share.status).toBe(201);
    const block = { id: "cal", type: "calendar.agenda", grid: { x: 0, y: 0, w: 6, h: 3 }, source: { instanceId: aliceInstance.calendar }, config: { days: 2 } };
    expect((await bob.post("/api/v1/widgets/data", { blocks: [block] })).body.data.cal).toMatchObject({ permission: "view", data: { events: [] } });
    expect((await alice.delete(`/api/v1/instances/${aliceInstance.calendar}/shares/${share.body.id}`)).status).toBe(204);
    expect((await bob.post("/api/v1/widgets/data", { blocks: [block] })).body.data.cal).toEqual({ type: "calendar.agenda", error: "not_found" });
  });

  it("rejects a malformed body", async () => {
    expect((await bob.post("/api/v1/widgets/data", { blocks: "nope" })).status).toBe(400);
    expect((await bob.post("/api/v1/widgets/data", { blocks: [{ id: "bad id!", type: "heading" }] })).status).toBe(400);
  });
});

describe("pages", () => {
  it("render for the owner and 404 for others", async () => {
    const id = (await alice.post("/api/v1/spaces", { name: "Page smoke", layout: layout(shopping("a", aliceInstance.shopping!), { id: "h", type: "heading", grid: { x: 6, y: 0, w: 6, h: 1 }, config: { text: "Hello" } }) })).body.id;
    for (const path of ["/spaces", `/spaces/${id}`, `/spaces/${id}/edit`]) {
      const reply = await alice.get(path);
      expect(reply.status, path).toBe(200);
    }
    expect((await alice.get(`/spaces/${id}`)).body).toContain("Page smoke");
    expect((await bob.get(`/spaces/${id}`)).status).toBe(404);
    expect((await bob.get(`/spaces/${id}/edit`)).status).toBe(404);
  });
});
