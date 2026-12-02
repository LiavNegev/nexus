import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHaClient, HaError } from "./client";
import { FakeHa, state } from "./fake-ha.testutil";
import { HaLiveConnection } from "./live";
import { buildRooms, planAction } from "./mapping";

let ha: FakeHa;
beforeEach(async () => {
  ha = new FakeHa();
  ha.states = [state("light.kitchen", "on", { friendly_name: "Kitchen", supported_color_modes: ["brightness"] }), state("sensor.t", "21")];
  ha.areas = [{ area_id: "kitchen", name: "Kitchen" }];
  ha.entities = [{ entity_id: "light.kitchen", area_id: "kitchen" }];
  await ha.start();
});
afterEach(async () => {
  await ha.stop().catch(() => {});
});

const clientFor = (url: string, token = ha.token) => createHaClient({ url, token, timeoutMs: 1500 });
const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof HaError ? e.code : "other"));
const until = async (cond: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 15));
  }
};

describe("connection test (REST)", () => {
  it("ok with a good token, and reads the version", async () => {
    const c = clientFor(ha.url);
    await expect(c.ping()).resolves.toBeUndefined();
    expect(await c.getVersion()).toBe("2026.1.0");
  });
  it("unauthorized with a bad token", async () => {
    expect(await code(clientFor(ha.url, "wrong-token-wrong-token-1").ping())).toBe("ha_unauthorized");
  });
  it("unreachable when nothing listens", async () => {
    const url = ha.url;
    await ha.stop();
    expect(await code(clientFor(url).ping())).toBe("ha_unreachable");
  });
  it("never puts the token in error text", async () => {
    const err = await clientFor(ha.url, "super-secret-token-123456").ping().catch((e: Error) => e);
    expect(String((err as Error).message)).not.toContain("super-secret");
  });
});

describe("rooms over WebSocket", () => {
  it("fetches registries and states and builds rooms", async () => {
    const snap = await clientFor(ha.url).fetchSnapshot();
    const rooms = buildRooms({ ...snap, access: "edit" });
    expect(rooms.map((r) => r.id)).toEqual(["kitchen", "unassigned"]);
    expect(rooms[0]!.entities[0]).toMatchObject({ entityId: "light.kitchen", actions: ["turn_on", "turn_off", "toggle", "set_brightness"] });
  });
  it("reports a bad token as unauthorized over the socket too", async () => {
    expect(await code(clientFor(ha.url, "wrong-token-wrong-token-1").fetchSnapshot())).toBe("ha_unauthorized");
  });
});

describe("service calls", () => {
  it("sends the planned payload to the right service", async () => {
    const plan = planAction("light.kitchen", "set_brightness", 200, "edit");
    if (!plan.ok) throw new Error("plan");
    await clientFor(ha.url).callService(plan.domain, plan.service, plan.data);
    expect(ha.serviceCalls).toEqual([{ domain: "light", service: "turn_on", data: { entity_id: "light.kitchen", brightness: 200 } }]);
  });
  it("refuses a malformed service name before sending", async () => {
    expect(await code(clientFor(ha.url).callService("light/../x", "turn_on"))).toBe("ha_rejected");
    expect(ha.serviceCalls).toHaveLength(0);
  });
});

describe("live connection (hub core)", () => {
  it("delivers state_changed to subscribers", async () => {
    const live = new HaLiveConnection(clientFor(ha.url), { backoffMs: () => 20 });
    const seen: string[] = [];
    live.subscribe((c) => seen.push(`${c.entityId}=${c.newState?.state}`));
    await until(() => live.status === "connected");
    ha.emitStateChanged(state("light.kitchen", "off"));
    await until(() => seen.length === 1);
    expect(seen).toEqual(["light.kitchen=off"]);
    live.close();
  });

  it("reconnects after the server drops, then delivers events again", async () => {
    const live = new HaLiveConnection(clientFor(ha.url), { backoffMs: () => 30 });
    const seen: string[] = [];
    live.subscribe((c) => seen.push(c.newState?.state ?? ""));
    await until(() => live.status === "connected");
    const port = ha.port;
    await ha.stop();
    await until(() => live.status === "connecting");
    ha = Object.assign(new FakeHa(), { states: ha.states, areas: ha.areas, entities: ha.entities });
    await ha.start(port);
    await until(() => live.status === "connected");
    ha.emitStateChanged(state("light.kitchen", "on"));
    await until(() => seen.length === 1);
    live.close();
  });

  it("closes after the last subscriber leaves, and tells subscribers when closed", async () => {
    const live = new HaLiveConnection(clientFor(ha.url), { idleCloseMs: 40 });
    const off = live.subscribe(() => {});
    await until(() => live.status === "connected");
    off();
    await until(() => live.isStopped);
    let ended = false;
    const live2 = new HaLiveConnection(clientFor(ha.url));
    live2.subscribe(() => {}, () => (ended = true));
    live2.close();
    expect(ended).toBe(true);
  });

  it("stops retrying on a rejected token", async () => {
    const live = new HaLiveConnection(clientFor(ha.url, "wrong-token-wrong-token-1"), { backoffMs: () => 10 });
    live.subscribe(() => {});
    await until(() => live.status === "unauthorized");
    live.close();
  });
});
