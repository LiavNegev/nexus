import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schema } from "@panel/db";
import { Client, connect, seedUser, signIn } from "./helpers";

/**
 * Cross-user denial over real HTTP: owner, a grantee who may edit, a grantee who may only
 * view, and a stranger. Everything goes through the running Next.js server.
 */
const db = connect();
let admin: Client;
let owner: Client;
let editor: Client;
let viewer: Client;
let stranger: Client;
let ids: { owner: string; editor: string; viewer: string; stranger: string; admin: string };
const instance: Record<string, string> = {};
let shareOf: Record<string, string> = {};

const TO = new Date(Date.now() + 86_400_000).toISOString();
const FROM = new Date().toISOString();

beforeAll(async () => {
  const users = {
    admin: await seedUser(db.db, "Admin", "admin"),
    owner: await seedUser(db.db, "Owner"),
    editor: await seedUser(db.db, "Editor"),
    viewer: await seedUser(db.db, "Viewer"),
    stranger: await seedUser(db.db, "Stranger"),
  };
  ids = { admin: users.admin.id, owner: users.owner.id, editor: users.editor.id, viewer: users.viewer.id, stranger: users.stranger.id };
  admin = await signIn(users.admin.email);
  owner = await signIn(users.owner.email);
  editor = await signIn(users.editor.email);
  viewer = await signIn(users.viewer.email);
  stranger = await signIn(users.stranger.email);

  const instances = (await owner.get("/api/v1/instances")).body.own as { id: string; module: string }[];
  for (const i of instances) instance[i.module] = i.id;

  // Editor: edit on shopping and calendar; viewer: view on shopping and calendar. Finance, nutrition
  // and the printer cannot be shared (ADR-022); a share row that exists anyway (old data, a bug)
  // must still grant nothing, so the viewer gets such rows inserted directly.
  for (const module of ["shopping", "calendar"]) {
    expect((await owner.post(`/api/v1/instances/${instance[module]}/shares`, { granteeId: ids.editor, permission: "edit" })).status).toBe(201);
  }
  shareOf = {};
  for (const module of ["shopping", "calendar"]) {
    const reply = await owner.post(`/api/v1/instances/${instance[module]}/shares`, { granteeId: ids.viewer, permission: "view" });
    expect(reply.status).toBe(201);
    shareOf[module] = reply.body.id;
  }
  for (const module of ["finance", "nutrition", "printer"]) {
    const refused = await owner.post(`/api/v1/instances/${instance[module]}/shares`, { granteeId: ids.viewer, permission: "view" });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({ error: "not_shareable" });
    await db.db.insert(schema.shares).values({ instanceId: instance[module]!, granteeId: ids.viewer, permission: "edit" });
  }
  // The owner's own shopping item, to look for in other people's answers.
  expect((await owner.post("/api/v1/shopping/items", { name: "owner-secret-milk" })).status).toBe(200);
}, 120_000);

afterAll(async () => {
  await db.pool.end();
});

const names = (body: { items: { name: string }[] }) => body.items.map((i) => i.name);

describe("signed out", () => {
  it("module and admin endpoints answer 401", async () => {
    const anon = new Client();
    for (const path of ["/api/v1/shopping", "/api/v1/calendar", "/api/v1/finance", "/api/v1/nutrition", "/api/v1/admin/users", "/api/v1/instances", "/api/v1/me", "/api/v1/users/directory"]) {
      expect((await anon.get(path)).status, path).toBe(401);
    }
  });
});

describe("shopping: owner, edit grantee, view grantee, stranger", () => {
  const q = () => `?instance=${instance.shopping}`;

  it("GET: everyone with access sees the owner's list, the stranger gets 404", async () => {
    for (const [who, client] of [["owner", owner], ["editor", editor], ["viewer", viewer]] as const) {
      const reply = await client.get(`/api/v1/shopping${q()}`);
      expect(reply.status, who).toBe(200);
      expect(names(reply.body), who).toContain("owner-secret-milk");
    }
    const denied = await stranger.get(`/api/v1/shopping${q()}`);
    expect(denied.status).toBe(404);
    expect(JSON.stringify(denied.body)).not.toContain("owner-secret-milk");
  });

  it("without ?instance a grantee only ever gets their own data", async () => {
    for (const client of [editor, viewer, stranger]) {
      const reply = await client.get("/api/v1/shopping");
      expect(reply.status).toBe(200);
      expect(names(reply.body)).not.toContain("owner-secret-milk");
    }
  });

  it("POST: owner and edit grantee may add; view grantee and stranger get 404 and nothing is written", async () => {
    expect((await owner.post(`/api/v1/shopping/items${q()}`, { name: "from-owner" })).status).toBe(200);
    expect((await editor.post(`/api/v1/shopping/items${q()}`, { name: "from-editor" })).status).toBe(200);
    expect((await viewer.post(`/api/v1/shopping/items${q()}`, { name: "from-viewer" })).status).toBe(404);
    expect((await stranger.post(`/api/v1/shopping/items${q()}`, { name: "from-stranger" })).status).toBe(404);
    const list = names((await owner.get(`/api/v1/shopping${q()}`)).body);
    expect(list).toContain("from-editor");
    expect(list).not.toContain("from-viewer");
    expect(list).not.toContain("from-stranger");
  });

  it("PATCH: same rules, and an item id of someone else cannot be reached through your own instance", async () => {
    const items = (await owner.get(`/api/v1/shopping${q()}`)).body.items as { id: string; name: string }[];
    const item = items.find((i) => i.name === "owner-secret-milk")!;
    expect((await editor.patch(`/api/v1/shopping/items/${item.id}${q()}`, { state: "in_cart" })).status).toBe(200);
    expect((await viewer.patch(`/api/v1/shopping/items/${item.id}${q()}`, { state: "off" })).status).toBe(404);
    expect((await stranger.patch(`/api/v1/shopping/items/${item.id}${q()}`, { state: "off" })).status).toBe(404);
    // The stranger's own instance does not contain the item: the id resolves to "not found".
    expect((await stranger.patch(`/api/v1/shopping/items/${item.id}`, { state: "off" })).status).toBe(404);
    const after = (await owner.get(`/api/v1/shopping${q()}`)).body.items.find((i: { id: string }) => i.id === item.id);
    expect(after.state).toBe("in_cart");
  });

  it("DELETE and finish need edit too", async () => {
    expect((await viewer.post(`/api/v1/shopping/finish${q()}`)).status).toBe(404);
    expect((await viewer.delete(`/api/v1/shopping/categories/00000000-0000-4000-8000-000000000000${q()}`)).status).toBe(404);
  });
});

describe("calendar, finance, nutrition reads", () => {
  it("calendar events: view grantee reads, stranger gets 404", async () => {
    const path = (id: string) => `/api/v1/calendar/events?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}&instance=${id}`;
    expect((await owner.get(path(instance.calendar!))).status).toBe(200);
    expect((await viewer.get(path(instance.calendar!))).status).toBe(200);
    expect((await editor.get(path(instance.calendar!))).status).toBe(200);
    expect((await stranger.get(path(instance.calendar!))).status).toBe(404);
  });

  it("finance is private: only the owner reads; a grantee row (even edit) and a stranger get 404", async () => {
    for (const sub of ["", "/transactions", "/net-worth"]) {
      const path = `/api/v1/finance${sub}?instance=${instance.finance}`;
      expect((await owner.get(path)).status, sub).toBe(200);
      expect((await viewer.get(path)).status, `${sub} viewer (stray share row)`).toBe(404);
      expect((await stranger.get(path)).status, sub).toBe(404);
      expect((await editor.get(path)).status, sub).toBe(404);
    }
  });

  it("nutrition and the printer are private too, for reads and writes", async () => {
    const path = `/api/v1/nutrition?instance=${instance.nutrition}`;
    expect((await owner.get(path)).status).toBe(200);
    expect((await viewer.get(path)).status).toBe(404);
    expect((await stranger.get(path)).status).toBe(404);
    expect((await viewer.put(`/api/v1/nutrition/goals?instance=${instance.nutrition}`, { calories: 2000, protein: null, carbs: null, fat: null })).status).toBe(404);
    expect((await viewer.get(`/api/v1/printer?instance=${instance.printer}`)).status).toBe(404);
  });

  it("an instance of another module is 404, even for its owner", async () => {
    expect((await owner.get(`/api/v1/calendar?instance=${instance.shopping}`)).status).toBe(404);
    expect((await owner.get(`/api/v1/shopping?instance=${instance.finance}`)).status).toBe(404);
    expect((await viewer.get(`/api/v1/nutrition?instance=${instance.shopping}`)).status).toBe(404);
  });

  it("malformed or unknown instance ids are 404, not 500", async () => {
    expect((await owner.get("/api/v1/shopping?instance=not-a-uuid")).status).toBe(404);
    expect((await owner.get("/api/v1/shopping?instance=00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

describe("owner-only actions ignore shares", () => {
  it("calendar account and OAuth start", async () => {
    const body = { clientId: "x".repeat(12), clientSecret: "y".repeat(12), redirectUri: "https://example.test/api/v1/calendar/oauth/callback" };
    expect((await editor.put(`/api/v1/calendar/account?instance=${instance.calendar}`, body)).status).toBe(404);
    expect((await editor.delete(`/api/v1/calendar/account?instance=${instance.calendar}`)).status).toBe(404);
    expect((await editor.get(`/api/v1/calendar/oauth/start?instance=${instance.calendar}`)).status).toBe(404);
  });

  it("bank connections: create, change and delete", async () => {
    const q = `?instance=${instance.finance}`;
    expect((await viewer.post(`/api/v1/finance/connections${q}`, { provider: "x", label: "x", credentials: {} })).status).toBe(404);
    const id = "00000000-0000-4000-8000-000000000000";
    expect((await viewer.patch(`/api/v1/finance/connections/${id}${q}`, { label: "x" })).status).toBe(404);
    expect((await viewer.delete(`/api/v1/finance/connections/${id}${q}`)).status).toBe(404);
  });

  it("sharing management belongs to the owner", async () => {
    const base = `/api/v1/instances/${instance.shopping}`;
    for (const client of [editor, viewer, stranger]) {
      expect((await client.get(`${base}/shares`)).status).toBe(404);
      expect((await client.post(`${base}/shares`, { granteeId: ids.stranger, permission: "edit" })).status).toBe(404);
      expect((await client.patch(base, { name: "mine now" })).status).toBe(404);
      expect((await client.patch(`${base}/shares/${shareOf.shopping}`, { permission: "edit" })).status).toBe(404);
    }
    // A grantee cannot remove somebody else's share either.
    expect((await editor.delete(`${base}/shares/${shareOf.shopping}`)).status).toBe(404);
  });

  it("share validation: not with yourself, grantee must exist", async () => {
    const base = `/api/v1/instances/${instance.smartHome}/shares`;
    expect((await owner.post(base, { granteeId: ids.owner, permission: "view" })).status).toBe(400);
    expect((await owner.post(base, { granteeId: "no-such-user", permission: "view" })).status).toBe(400);
    expect((await owner.post(base, { granteeId: ids.stranger, permission: "owner" })).status).toBe(400);
  });

  it("sharing again replaces the permission (upsert) and the list shows grantees", async () => {
    const base = `/api/v1/instances/${instance.smartHome}/shares`;
    expect((await owner.post(base, { granteeId: ids.stranger, permission: "view" })).status).toBe(201);
    expect((await owner.post(base, { granteeId: ids.stranger, permission: "edit" })).status).toBe(201);
    const list = (await owner.get(base)).body.shares as { grantee: { id: string }; permission: string }[];
    expect(list.filter((s) => s.grantee.id === ids.stranger)).toHaveLength(1);
    expect(list.find((s) => s.grantee.id === ids.stranger)!.permission).toBe("edit");
    // Clean up so later tests keep the stranger a stranger.
    const share = (await owner.get(base)).body.shares.find((s: { grantee: { id: string } }) => s.grantee.id === ids.stranger);
    expect((await owner.delete(`${base}/${share.id}`)).status).toBe(204);
  });
});

describe("instances and directory", () => {
  it("lists own and shared instances with the caller's permission", async () => {
    const body = (await viewer.get("/api/v1/instances")).body as { own: { module: string }[]; shared: { module: string; permission: string; owner: { id: string } }[] };
    expect(body.own.length).toBeGreaterThanOrEqual(7);
    expect(body.shared.map((s) => s.module).sort()).toEqual(["calendar", "shopping"]);
    expect(body.shared.every((s) => s.permission === "view" && s.owner.id === ids.owner)).toBe(true);
    expect((await stranger.get("/api/v1/instances")).body.shared).toEqual([]);
  });

  it("the directory lists other users, with only id, name and e-mail", async () => {
    const users = (await viewer.get("/api/v1/users/directory")).body.users as Record<string, string>[];
    expect(users.map((u) => u.id)).not.toContain(ids.viewer);
    expect(users.map((u) => u.id)).toContain(ids.owner);
    for (const u of users) expect(Object.keys(u).sort()).toEqual(["email", "id", "name"]);
  });

  it("the owner can rename an instance", async () => {
    const reply = await owner.patch(`/api/v1/instances/${instance.shopping}`, { name: "Family list" });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ id: instance.shopping, name: "Family list", permission: "owner" });
  });
});

describe("leaving and revoking", () => {
  it("a revoked share is 404 immediately", async () => {
    const path = `/api/v1/calendar?instance=${instance.calendar}`;
    expect((await viewer.get(path)).status).toBe(200);
    expect((await owner.delete(`/api/v1/instances/${instance.calendar}/shares/${shareOf.calendar}`)).status).toBe(204);
    expect((await viewer.get(path)).status).toBe(404);
  });

  it("a grantee can leave a share; then access is gone", async () => {
    const path = `/api/v1/shopping?instance=${instance.shopping}`;
    expect((await editor.get(path)).status).toBe(200);
    const mine = (await editor.get("/api/v1/sharing")).body.sharedWithMe.find((s: { module: string }) => s.module === "shopping");
    expect((await editor.delete(`/api/v1/instances/${instance.shopping}/shares/${mine.shareId}`)).status).toBe(204);
    expect((await editor.get(path)).status).toBe(404);
    expect((await editor.delete(`/api/v1/instances/${instance.shopping}/shares/${mine.shareId}`)).status).toBe(404);
  });
});

describe("pages", () => {
  it("every module page renders for the owner and for a grantee; a stranger gets the 404 page for it", async () => {
    for (const page of ["/", "/shopping", "/calendar", "/finance", "/nutrition", "/shared", "/notifications"]) {
      expect((await owner.get(page)).status, page).toBe(200);
    }
    // viewer still has shopping (the calendar share was removed above); nutrition was never shareable
    expect((await viewer.get(`/shopping?instance=${instance.shopping}`)).status).toBe(200);
    expect((await viewer.get(`/nutrition?instance=${instance.nutrition}`)).status).toBe(404);
    expect((await stranger.get(`/shopping?instance=${instance.shopping}`)).status).toBe(404);
    expect((await viewer.get(`/calendar?instance=${instance.calendar}`)).status).toBe(404);
  });

  it("the home page lists what is shared with the viewer", async () => {
    const html = (await viewer.get("/")).body as string;
    expect(html).toContain(`/shopping?instance=${instance.shopping}`);
    expect(html).not.toContain("owner@example.test");
  });
});

describe("/me", () => {
  it("returns the contract shape", async () => {
    const { status, body } = await owner.get("/api/v1/me");
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ id: ids.owner, name: "Owner", email: "owner@example.test", role: "member", locale: null, theme: "system" });
    expect(typeof body.user.createdAt).toBe("string");
    // The API test server runs with Google sign-in enabled (see global-setup.ts).
    expect(body.features).toEqual({ googleLogin: true });
  });

  it("PATCH changes name, locale and theme, sets the locale cookie, and refuses role", async () => {
    const reply = await editor.patch("/api/v1/me", { name: "Editor Two", locale: "en", theme: "dark" });
    expect(reply.status).toBe(200);
    expect(reply.body.user).toMatchObject({ name: "Editor Two", locale: "en", theme: "dark" });
    expect(reply.headers.getSetCookie().join(";")).toContain("panel_locale=en");
    expect((await editor.patch("/api/v1/me", { role: "admin" })).status).toBe(400);
    expect((await editor.patch("/api/v1/me", {})).status).toBe(400);
    expect((await editor.get("/api/v1/me")).body.user.role).toBe("member");
  });

  it("GET /modules hides system modules from members", async () => {
    const member = (await owner.get("/api/v1/modules")).body.modules as { id: string; kind: string }[];
    expect(member.map((m) => m.id)).not.toContain("server");
    expect(member.map((m) => m.id)).not.toContain("apps");
    expect(member.every((m) => m.kind === "shareable")).toBe(true);
    const asAdmin = (await admin.get("/api/v1/modules")).body.modules as { id: string; kind: string }[];
    expect(asAdmin.filter((m) => m.kind === "system").map((m) => m.id).sort()).toEqual(["apps", "server"]);
  });
});

describe("system modules and admin are admin-only", () => {
  it("members get 404 on the API", async () => {
    for (const path of ["/api/v1/apps", "/api/v1/admin/users", "/api/v1/admin/invites", "/api/v1/admin/audit"]) {
      expect((await owner.get(path)).status, path).toBe(404);
    }
    expect((await owner.post("/api/v1/admin/invites", {})).status).toBe(404);
    expect((await owner.patch(`/api/v1/admin/users/${ids.viewer}`, { role: "admin" })).status).toBe(404);
    expect((await owner.delete(`/api/v1/admin/users/${ids.viewer}`, { password: "x" })).status).toBe(404);
    expect((await owner.post("/api/v1/apps/jellyfin/action", { action: "stop" })).status).toBe(404);
  });

  it("the server module says 403 instead (ADR-028; every route: server-host.api.ts)", async () => {
    expect((await owner.get("/api/v1/server")).status).toBe(403);
    expect((await owner.post("/api/v1/server/containers/web/restart")).status).toBe(403);
  });

  it("members get the 404 page for /server, /apps and /admin; admins do not", async () => {
    for (const path of ["/server", "/apps", "/admin"]) expect((await owner.get(path)).status, path).toBe(404);
    expect((await admin.get("/admin")).status).toBe(200);
  });

  it("the admin sees all users", async () => {
    const { status, body } = await admin.get("/api/v1/admin/users");
    expect(status).toBe(200);
    expect(body.users.map((u: { email: string }) => u.email)).toContain("owner@example.test");
  });
});
