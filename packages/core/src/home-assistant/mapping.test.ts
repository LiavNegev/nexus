import { describe, expect, it } from "vitest";
import type { HaState } from "./client";
import { actionsFor, buildRooms, pickAttributes, planAction, toEntity } from "./mapping";
import { state } from "./fake-ha.testutil";

describe("pickAttributes", () => {
  it("keeps only the allow-listed attributes", () => {
    const out = pickAttributes({ brightness: 10, friendly_name: "x", access_token: "secret", entity_picture: "/p", icon: "mdi:a", hvac_modes: ["off"], supported_features: 3, temperature: null });
    expect(out).toEqual({ brightness: 10, icon: "mdi:a", hvac_modes: ["off"] });
  });
});

describe("toEntity", () => {
  it("maps name, domain, state and lastChanged", () => {
    const e = toEntity(state("light.lamp", "on", { friendly_name: "Lamp", supported_color_modes: ["brightness"], brightness: 100 }), "edit")!;
    expect(e).toMatchObject({ entityId: "light.lamp", domain: "light", name: "Lamp", state: "on", lastChanged: "2026-01-01T10:00:00+00:00" });
    expect(e.actions).toEqual(["turn_on", "turn_off", "toggle", "set_brightness"]);
  });
  it("falls back to the entity id as name and hides unlisted domains", () => {
    expect(toEntity(state("sensor.t", "20"), "view")!.name).toBe("sensor.t");
    for (const id of ["person.me", "device_tracker.phone", "update.x", "sun.sun", "zone.home", "automation.a"]) expect(toEntity(state(id, "x"), "owner")).toBeNull();
  });
});

describe("actions by access", () => {
  const lock = state("lock.door", "locked");
  const light = state("light.a", "off", { supported_color_modes: ["onoff"] });
  it("view-only gets no actions", () => {
    expect(actionsFor(light, "view")).toEqual([]);
    expect(toEntity(lock, "view")!.actions).toEqual([]);
  });
  it("lock/unlock only for the owner", () => {
    expect(actionsFor(lock, "edit")).toEqual([]);
    expect(actionsFor(lock, "owner")).toEqual(["lock", "unlock"]);
  });
  it("plain on/off lights have no brightness", () => {
    expect(actionsFor(light, "edit")).not.toContain("set_brightness");
  });
  it("covers follow supported_features", () => {
    expect(actionsFor(state("cover.s", "open", { supported_features: 3 }), "edit")).toEqual(["open_cover", "close_cover"]);
    expect(actionsFor(state("cover.s", "open", { supported_features: 15 }), "edit")).toEqual(["open_cover", "close_cover", "stop_cover", "set_cover_position"]);
  });
  it("sensors are read-only", () => {
    expect(actionsFor(state("sensor.t", "1"), "owner")).toEqual([]);
  });
});

describe("planAction (allow-list and value validation)", () => {
  it("maps actions to service calls", () => {
    expect(planAction("light.a", "set_brightness", 128, "edit")).toEqual({ ok: true, domain: "light", service: "turn_on", data: { entity_id: "light.a", brightness: 128 } });
    expect(planAction("light.a", "set_brightness", 0, "edit")).toMatchObject({ service: "turn_off" });
    expect(planAction("cover.c", "set_cover_position", 40, "edit")).toEqual({ ok: true, domain: "cover", service: "set_cover_position", data: { entity_id: "cover.c", position: 40 } });
    expect(planAction("button.b", "press", null, "edit")).toMatchObject({ domain: "button", service: "press" });
    expect(planAction("scene.s", "activate", undefined, "edit")).toMatchObject({ domain: "scene", service: "turn_on" });
    expect(planAction("script.s", "activate", undefined, "edit")).toMatchObject({ domain: "script", service: "turn_on" });
    expect(planAction("vacuum.v", "start", null, "edit")).toMatchObject({ domain: "vacuum", service: "start" });
    expect(planAction("vacuum.v", "return_to_base", null, "edit")).toMatchObject({ service: "return_to_base" });
    expect(planAction("climate.c", "set_temperature", 22.5, "edit")).toMatchObject({ data: { entity_id: "climate.c", temperature: 22.5 } });
    expect(planAction("climate.c", "set_hvac_mode", "cool", "edit")).toMatchObject({ service: "set_hvac_mode", data: { hvac_mode: "cool" } });
    expect(planAction("media_player.m", "media_play_pause", null, "edit")).toMatchObject({ service: "media_play_pause" });
  });
  it("rejects actions outside the domain's allow-list", () => {
    expect(planAction("switch.a", "set_brightness", 5, "edit")).toEqual({ ok: false, error: "invalid_action" });
    expect(planAction("sensor.a", "turn_on", null, "owner")).toEqual({ ok: false, error: "invalid_action" });
    expect(planAction("alarm_control_panel.a", "turn_off", null, "owner")).toEqual({ ok: false, error: "invalid_action" });
    expect(planAction("light.a", "press", null, "edit")).toEqual({ ok: false, error: "invalid_action" });
  });
  it("rejects out-of-range values", () => {
    for (const v of [-1, 256, 1.5, "10", null, NaN]) expect(planAction("light.a", "set_brightness", v, "edit")).toEqual({ ok: false, error: "invalid_value" });
    for (const v of [-1, 101, 50.5, "x"]) expect(planAction("cover.a", "set_cover_position", v, "edit")).toEqual({ ok: false, error: "invalid_value" });
    for (const v of [-5, 101, Infinity, "20"]) expect(planAction("climate.a", "set_temperature", v, "edit")).toEqual({ ok: false, error: "invalid_value" });
    for (const v of ["", "Cool!", 3, "x".repeat(40)]) expect(planAction("climate.a", "set_hvac_mode", v, "edit")).toEqual({ ok: false, error: "invalid_value" });
  });
  it("only accepts HVAC modes the entity lists", () => {
    const climate = state("climate.a", "off", { hvac_modes: ["off", "cool"], temperature: 20 });
    expect(planAction("climate.a", "set_hvac_mode", "heat", "edit", climate)).toEqual({ ok: false, error: "invalid_value" });
    expect(planAction("climate.a", "set_hvac_mode", "cool", "edit", climate)).toMatchObject({ ok: true });
  });
  it("checks capabilities when the state is known", () => {
    const light = state("light.a", "on", { supported_color_modes: ["onoff"] });
    expect(planAction("light.a", "set_brightness", 10, "edit", light)).toEqual({ ok: false, error: "invalid_action" });
  });
  it("view can never act; lock needs owner", () => {
    expect(planAction("light.a", "turn_on", null, "view")).toEqual({ ok: false, error: "forbidden" });
    expect(planAction("lock.a", "unlock", null, "edit")).toEqual({ ok: false, error: "forbidden" });
    expect(planAction("lock.a", "unlock", null, "owner")).toMatchObject({ ok: true, domain: "lock", service: "unlock" });
  });
});

describe("buildRooms", () => {
  const states: HaState[] = [
    state("light.kitchen", "on", { friendly_name: "Kitchen light", supported_color_modes: ["brightness"] }),
    state("sensor.temp", "21", { friendly_name: "Temp", unit_of_measurement: "°C" }),
    state("switch.dev", "off", { friendly_name: "Via device" }),
    state("light.hidden", "on"),
    state("light.disabled", "on"),
    state("sensor.rssi", "-60"),
    state("switch.orphan", "off"),
    state("person.me", "home"),
  ];
  const areas = [
    { area_id: "living", name: "Living" },
    { area_id: "kitchen", name: "Kitchen" },
    { area_id: "empty", name: "Empty" },
  ];
  const devices = [{ id: "d1", area_id: "living" }];
  const entities = [
    { entity_id: "light.kitchen", area_id: "kitchen" },
    { entity_id: "sensor.temp", device_id: "d1", area_id: "kitchen" }, // entity area beats device area
    { entity_id: "switch.dev", device_id: "d1" },
    { entity_id: "light.hidden", hidden_by: "user", area_id: "kitchen" },
    { entity_id: "light.disabled", disabled_by: "integration", area_id: "kitchen" },
    { entity_id: "sensor.rssi", area_id: "kitchen", entity_category: "diagnostic" },
  ];

  it("groups by entity area, then device area, then unassigned", () => {
    const rooms = buildRooms({ states, areas, devices, entities, access: "edit" });
    expect(rooms.map((r) => [r.id, r.entities.map((e) => e.entityId)])).toEqual([
      ["kitchen", ["light.kitchen", "sensor.temp"]],
      ["living", ["switch.dev"]],
      ["unassigned", ["switch.orphan"]],
    ]);
    expect(rooms[2]).toMatchObject({ haAreaId: null, name: "Unassigned" });
    expect(rooms[0]).toMatchObject({ haAreaId: "kitchen", hidden: false });
  });
  it("applies name, order and hidden overrides", () => {
    const rooms = buildRooms({ states, areas, devices, entities, access: "view", overrides: { living: { name: "Salon", sortOrder: -1 }, kitchen: { hidden: true } } });
    expect(rooms.map((r) => [r.id, r.name, r.hidden])).toEqual([
      ["living", "Salon", false],
      ["kitchen", "Kitchen", true],
      ["unassigned", "Unassigned", false],
    ]);
    expect(rooms.flatMap((r) => r.entities).every((e) => e.actions.length === 0)).toBe(true);
  });
  it("treats an unknown area id as unassigned", () => {
    const rooms = buildRooms({ states: [state("switch.x", "on")], areas: [], devices: [], entities: [{ entity_id: "switch.x", area_id: "gone" }], access: "edit" });
    expect(rooms.map((r) => r.id)).toEqual(["unassigned"]);
  });
});
