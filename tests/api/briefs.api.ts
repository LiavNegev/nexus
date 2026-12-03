import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, connect, seedUser, signIn } from "./helpers";

/**
 * Module briefs over real HTTP (contract: listBriefs, getBrief): signed out, someone else's
 * instance, members and the server brief, and the shape of what comes back.
 */
const db = connect();
let admin: Client;
let owner: Client;
let viewer: Client;
let stranger: Client;
let ids: { owner: string; viewer: string };
const instance: Record<string, string> = {};

beforeAll(async () => {
  const users = {
    admin: await seedUser(db.db, "BAdmin", "admin"),
    owner: await seedUser(db.db, "BOwner"),
    viewer: await seedUser(db.db, "BViewer"),
    stranger: await seedUser(db.db, "BStranger"),
  };
  ids = { owner: users.owner.id, viewer: users.viewer.id };
  admin = await signIn(users.admin.email);
  owner = await signIn(users.owner.email);
  viewer = await signIn(users.viewer.email);
  stranger = await signIn(users.stranger.email);
  for (const i of (await owner.get("/api/v1/instances")).body.own as { id: string; module: string }[]) instance[i.module] = i.id;
  expect((await owner.post(`/api/v1/instances/${instance.shopping}/shares`, { granteeId: ids.viewer, permission: "view" })).status).toBe(201);
  for (const name of ["Milk", "Eggs", "Bread", "Rice"]) expect((await owner.post("/api/v1/shopping/items", { name })).status).toBe(200);
}, 120_000);

afterAll(async () => {
  await db.pool.end();
});

/** The Brief schema's required keys and types, spelled out (no schema validator is in the test deps). */
function expectBriefShape(brief: Record<string, unknown>) {
  for (const key of ["module", "instanceId", "status", "reason", "figures", "items", "more", "updatedAt", "href", "refreshSeconds", "private", "detail"]) expect(brief, key).toHaveProperty(key);
  expect(["ok", "warning", "error", "not_configured"]).toContain(brief.status);
  expect(Array.isArray(brief.figures) && (brief.figures as unknown[]).length <= 4).toBe(true);
  expect(Array.isArray(brief.items) && (brief.items as unknown[]).length <= 3).toBe(true);
  for (const f of brief.figures as Record<string, unknown>[]) {
    expect(typeof f.key).toBe("string");
    expect(["count", "percent", "money", "duration_s", "kcal"]).toContain(f.unit);
    expect(f.value === null || typeof f.value === "number").toBe(true);
  }
  for (const i of brief.items as Record<string, unknown>[]) expect(typeof i.text).toBe("string");
  expect(Number.isInteger(brief.more) && (brief.more as number) >= 0).toBe(true);
  expect(Number.isInteger(brief.refreshSeconds) && (brief.refreshSeconds as number) >= 10).toBe(true);
  expect(typeof brief.private).toBe("boolean");
  expect(typeof brief.href).toBe("string");
}

describe("signed out", () => {
  it("answers 401", async () => {
    const anon = new Client();
    for (const path of ["/api/v1/briefs", "/api/v1/briefs/shopping", "/api/v1/briefs/server"]) expect((await anon.get(path)).status, path).toBe(401);
  });
});

describe("GET /briefs", () => {
  it("lists a member's tiles in menu order with the contract's shape, no system modules", async () => {
    const reply = await owner.get("/api/v1/briefs");
    expect(reply.status).toBe(200);
    const tiles = reply.body.briefs as Record<string, unknown>[];
    expect(tiles.map((x) => x.module)).toEqual(["calendar", "tasks", "finance", "nutrition", "shopping", "smartHome", "printer"]);
    for (const tile of tiles) {
      expect(Object.keys(tile).sort()).toEqual(["href", "instanceId", "kind", "module", "sharedBy", "title"]);
      expect(["brief", "link"]).toContain(tile.kind);
    }
    expect(tiles.find((x) => x.module === "smartHome")!.kind).toBe("link");
  });

  it("gives admins server and apps (a link), and shows shared instances with who shared them", async () => {
    const adminTiles = (await admin.get("/api/v1/briefs")).body.briefs as { module: string; kind: string }[];
    expect(adminTiles.map((x) => x.module)).toContain("server");
    expect(adminTiles.find((x) => x.module === "apps")!.kind).toBe("link");
    const shared = ((await viewer.get("/api/v1/briefs")).body.briefs as { sharedBy: { id: string; name: string } | null; module: string; instanceId: string; href: string }[]).filter((x) => x.sharedBy);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ module: "shopping", instanceId: instance.shopping, href: `/shopping?instance=${instance.shopping}`, sharedBy: { id: ids.owner, name: "BOwner" } });
    expect(((await stranger.get("/api/v1/briefs")).body.briefs as { sharedBy: unknown }[]).some((x) => x.sharedBy)).toBe(false);
  });
});

describe("GET /briefs/{module}", () => {
  it("returns the caller's own brief in the contract's shape", async () => {
    const reply = await owner.get("/api/v1/briefs/shopping");
    expect(reply.status).toBe(200);
    expectBriefShape(reply.body);
    expect(reply.body).toMatchObject({ module: "shopping", status: "ok", instanceId: null, more: 1, href: "/shopping" });
    for (const module of ["calendar", "tasks", "finance", "nutrition", "printer"]) {
      const r = await owner.get(`/api/v1/briefs/${module}`);
      expect(r.status, module).toBe(200);
      expectBriefShape(r.body);
    }
    expect((await owner.get("/api/v1/briefs/finance")).body).toMatchObject({ status: "not_configured", private: true });
  });

  it("shows a shared instance to the grantee and 404 to everyone else", async () => {
    const shared = await viewer.get(`/api/v1/briefs/shopping?instance=${instance.shopping}`);
    expect(shared.status).toBe(200);
    expect(shared.body.figures[0].value).toBe(4);
    expect(shared.body.instanceId).toBe(instance.shopping);
    expect((await stranger.get(`/api/v1/briefs/shopping?instance=${instance.shopping}`)).status).toBe(404);
    // Calendar was not shared to the viewer, and a shopping instance is not a calendar one.
    expect((await viewer.get(`/api/v1/briefs/calendar?instance=${instance.calendar}`)).status).toBe(404);
    expect((await viewer.get(`/api/v1/briefs/calendar?instance=${instance.shopping}`)).status).toBe(404);
    expect((await viewer.get("/api/v1/briefs/shopping?instance=not-a-uuid")).status).toBe(404);
  });

  it("answers 404 for the server brief to members and 200 to admins", async () => {
    expect((await owner.get("/api/v1/briefs/server")).status).toBe(404);
    const reply = await admin.get("/api/v1/briefs/server");
    expect(reply.status).toBe(200);
    expectBriefShape(reply.body);
    expect(reply.body.module).toBe("server");
  });

  it("answers 404 for modules without a brief and unknown modules", async () => {
    for (const module of ["smartHome", "apps", "nope"]) expect((await owner.get(`/api/v1/briefs/${module}`)).status, module).toBe(404);
  });
});
