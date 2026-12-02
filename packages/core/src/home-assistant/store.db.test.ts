import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey } from "../crypto";
import { HaError } from "./client";
import { FakeHa, state } from "./fake-ha.testutil";
import { deleteConnection, getConnection, getHomeAssistantForOwner, getRooms, runAction, saveConnection, updateRoomOverride } from "./store";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

suite("Home Assistant store (real database, fake HA)", () => {
  let t: TestDatabase;
  let ha: FakeHa;
  const owner = "ha-owner";
  const previousKey = process.env.APP_ENCRYPTION_KEY;

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = generateKey();
    t = await createTestDatabase();
    await t.db.insert(schema.user).values({ id: owner, name: owner, email: "ha-owner@example.test" });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
    if (previousKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = previousKey;
  });
  beforeEach(async () => {
    ha = new FakeHa();
    ha.states = [
      state("light.kitchen", "on", { friendly_name: "Kitchen", supported_color_modes: ["brightness"], supported_features: 0 }),
      state("lock.door", "locked", { friendly_name: "Door" }),
      state("switch.lonely", "off"),
    ];
    ha.areas = [{ area_id: "kitchen", name: "Kitchen" }];
    ha.entities = [{ entity_id: "light.kitchen", area_id: "kitchen" }];
    await ha.start();
  });
  afterEach(async () => {
    await deleteConnection(t.db, owner);
    await ha.stop().catch(() => {});
  });

  const save = () => saveConnection(t.db, owner, { url: ha.url, token: ha.token });
  const errCode = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof HaError ? e.code : String(e)));

  it("starts not configured", async () => {
    expect(await getConnection(t.db, owner)).toEqual({ configured: false, url: null, status: "not_configured", haVersion: null, lastError: null });
    expect(await getRooms(t.db, owner, "owner")).toEqual([]);
    expect(await getHomeAssistantForOwner(t.db, owner)).toBeNull();
  });

  it("tests before saving: a bad token or dead URL stores nothing", async () => {
    expect(await errCode(saveConnection(t.db, owner, { url: ha.url, token: "wrong-token-wrong-token-1" }))).toBe("ha_unauthorized");
    expect(await errCode(saveConnection(t.db, owner, { url: "http://127.0.0.1:1", token: ha.token }))).toBe("ha_unreachable");
    expect((await getConnection(t.db, owner)).configured).toBe(false);
    expect(await t.db.select().from(schema.integrationSecrets)).toHaveLength(0);
    expect(await saveConnection(t.db, owner, { url: "http://x/path", token: ha.token })).toEqual({ ok: false, error: "invalid_url" });
  });

  it("saves, encrypts the token at rest, never returns it", async () => {
    const result = await save();
    expect(result).toMatchObject({ ok: true, connection: { configured: true, url: ha.url, status: "connected", haVersion: "2026.1.0" } });

    const [secret] = await t.db.select().from(schema.integrationSecrets);
    expect(secret!.kind).toBe("ha_token");
    expect(secret!.valueEnc).toMatch(/^v1:/);
    expect(secret!.valueEnc).not.toContain(ha.token);

    const connection = await getConnection(t.db, owner);
    expect(JSON.stringify(connection)).not.toContain(ha.token);
    expect(Object.keys(connection).sort()).toEqual(["configured", "haVersion", "lastError", "status", "url"]);
    const [inst] = await t.db.select({ settings: schema.moduleInstances.settings }).from(schema.moduleInstances).where(eq(schema.moduleInstances.module, "smartHome"));
    expect(JSON.stringify(inst!.settings)).not.toContain(ha.token);
    expect(inst!.settings).toMatchObject({ url: ha.url });
  });

  it("re-saving replaces the token; deleting removes URL and token", async () => {
    await save();
    ha.token = "another-token-another-token-2";
    await save();
    expect(await t.db.select().from(schema.integrationSecrets)).toHaveLength(1);
    await deleteConnection(t.db, owner);
    expect(await t.db.select().from(schema.integrationSecrets)).toHaveLength(0);
    expect((await getConnection(t.db, owner)).status).toBe("not_configured");
  });

  it("reports live status when asked", async () => {
    await save();
    expect((await getConnection(t.db, owner, { check: true })).status).toBe("connected");
    ha.token = "rotated-in-ha-rotated-in-ha";
    expect(await getConnection(t.db, owner, { check: true })).toMatchObject({ status: "unauthorized", lastError: "ha_unauthorized" });
    await ha.stop();
    expect(await getConnection(t.db, owner, { check: true })).toMatchObject({ status: "unreachable", lastError: "ha_unreachable" });
  });

  it("lists rooms, with edit vs view actions", async () => {
    await save();
    const edit = await getRooms(t.db, owner, "edit");
    expect(edit.map((r) => r.id)).toEqual(["kitchen", "unassigned"]);
    expect(edit[0]!.entities[0]!.actions).toContain("turn_on");
    expect(edit[1]!.entities.map((e) => e.entityId).sort()).toEqual(["lock.door", "switch.lonely"]);
    expect(edit[1]!.entities.find((e) => e.domain === "lock")!.actions).toEqual([]);
    expect((await getRooms(t.db, owner, "owner"))[1]!.entities.find((e) => e.domain === "lock")!.actions).toEqual(["lock", "unlock"]);
    expect((await getRooms(t.db, owner, "view")).flatMap((r) => r.entities).every((e) => e.actions.length === 0)).toBe(true);
  });

  it("stores room overrides locally and survives disconnect/reconnect", async () => {
    await save();
    const room = await updateRoomOverride(t.db, owner, "edit", "kitchen", { name: "Cucina", sortOrder: 5, hidden: true });
    expect(room).toMatchObject({ id: "kitchen", name: "Cucina", sortOrder: 5, hidden: true });
    expect(await updateRoomOverride(t.db, owner, "edit", "nope", { hidden: true })).toBeNull();
    expect(await updateRoomOverride(t.db, owner, "edit", "kitchen", { name: null })).toMatchObject({ name: "Kitchen", hidden: true });
    await deleteConnection(t.db, owner);
    await save();
    expect((await getRooms(t.db, owner, "edit"))[0]).toMatchObject({ id: "kitchen", hidden: true });
  });

  it("runs an action as the right service call", async () => {
    await save();
    const result = await runAction(t.db, owner, "edit", "light.kitchen", "set_brightness", 99);
    expect(result).toMatchObject({ ok: true, entity: { entityId: "light.kitchen" } });
    expect(ha.serviceCalls).toEqual([{ domain: "light", service: "turn_on", data: { entity_id: "light.kitchen", brightness: 99 } }]);
  });

  it("refuses bad actions without calling HA", async () => {
    await save();
    expect(await runAction(t.db, owner, "edit", "light.kitchen", "set_brightness", 999)).toEqual({ ok: false, error: "invalid_value" });
    expect(await runAction(t.db, owner, "edit", "light.kitchen", "press", null)).toEqual({ ok: false, error: "invalid_action" });
    expect(await runAction(t.db, owner, "edit", "lock.door", "unlock", null)).toEqual({ ok: false, error: "forbidden" });
    expect(await runAction(t.db, owner, "view", "light.kitchen", "turn_off", null)).toEqual({ ok: false, error: "forbidden" });
    expect(await runAction(t.db, owner, "edit", "light.ghost", "turn_off", null)).toEqual({ ok: false, error: "not_found" });
    expect(await runAction(t.db, owner, "edit", "../etc", "turn_off", null)).toEqual({ ok: false, error: "invalid_entity" });
    expect(ha.serviceCalls).toHaveLength(0);
    expect(await runAction(t.db, owner, "owner", "lock.door", "unlock", null)).toMatchObject({ ok: true });
    expect(ha.serviceCalls).toEqual([{ domain: "lock", service: "unlock", data: { entity_id: "lock.door" } }]);
  });

  it("exposes a handle for other modules", async () => {
    await save();
    const handle = await getHomeAssistantForOwner(t.db, owner);
    expect(handle!.url).toBe(ha.url);
    expect((await handle!.getStates()).map((s) => s.entity_id)).toContain("light.kitchen");
    await handle!.callService("switch", "turn_on", { entity_id: "switch.lonely" });
    expect(ha.serviceCalls.at(-1)).toMatchObject({ domain: "switch", service: "turn_on" });
  });
});
