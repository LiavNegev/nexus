import { describe, expect, it } from "vitest";
import { state } from "../home-assistant/fake-ha.testutil";
import { buildPrinterStatus, emptyStatus, normalizeColor } from "./bambu";
import { P, printerStates } from "./fixtures.testutil";

const withStatus = (status: string, buttons: Array<"pause" | "resume" | "stop"> = ["pause", "resume", "stop"]) =>
  buildPrinterStatus(printerStates({ status, buttons }), P);

describe("buildPrinterStatus", () => {
  it("maps a printing job", () => {
    const r = buildPrinterStatus(printerStates(), P);
    expect(r).toMatchObject({
      configured: true,
      source: "home_assistant",
      online: true,
      state: "printing",
      jobName: "benchy.gcode.3mf",
      progress: 42,
      remainingMinutes: 95,
      layer: { current: 120, total: 300 },
      temperatures: { nozzle: { current: 215.4, target: 220 }, bed: { current: 59.8, target: 60 } },
      camera: true,
      updatedAt: "2026-01-01T10:00:00.000Z",
    });
    expect(r.ams).toEqual([
      { slot: 1, color: "#ff0000", material: "PLA", remainingPct: 80, active: true },
      { slot: 2, color: "#00ff00", material: "PETG", remainingPct: null, active: false },
    ]);
  });

  it.each([
    ["idle", "idle"],
    ["prepare", "preparing"],
    ["slicing", "preparing"],
    ["running", "printing"],
    ["pause", "paused"],
    ["finish", "finished"],
    ["failed", "failed"],
    ["offline", "offline"],
    ["unavailable", "offline"],
    ["weird", "unknown"],
  ])("state %s -> %s", (raw, expected) => {
    expect(withStatus(raw).state).toBe(expected);
  });

  it("is offline when the status entity is unavailable or offline", () => {
    expect(withStatus("unavailable").online).toBe(false);
    expect(withStatus("offline").online).toBe(false);
    expect(withStatus("idle").online).toBe(true);
  });

  it("handles missing entities without throwing", () => {
    const r = buildPrinterStatus([state("sensor.other_thing", "1")], P);
    expect(r).toMatchObject({ configured: true, online: false, state: "unknown", jobName: null, progress: null, remainingMinutes: null, layer: null, camera: false, updatedAt: null, ams: [] });
    expect(r.temperatures).toEqual({ nozzle: { current: null, target: null }, bed: { current: null, target: null } });
    expect(r.capabilities).toEqual({ pause: false, resume: false, stop: false });
  });

  it("treats unknown/unavailable values as null", () => {
    const states = printerStates().map((s) => (s.entity_id.endsWith("print_progress") || s.entity_id.endsWith("current_layer") ? { ...s, state: "unavailable" } : s));
    const r = buildPrinterStatus(states, P);
    expect(r.progress).toBeNull();
    expect(r.layer).toBeNull();
  });

  it("converts hours and seconds to minutes", () => {
    expect(buildPrinterStatus(printerStates({ remaining: { value: "1.5", unit: "h" } }), P).remainingMinutes).toBe(90);
    expect(buildPrinterStatus(printerStates({ remaining: { value: "600", unit: "s" } }), P).remainingMinutes).toBe(10);
    expect(buildPrinterStatus(printerStates({ remaining: { value: "47", unit: "min" } }), P).remainingMinutes).toBe(47);
  });

  it("does not mix up printers with similar prefixes", () => {
    const other = printerStates().map((s) => ({ ...s, entity_id: s.entity_id.replace(P, `${P}_2`), state: s.state === "running" ? "idle" : s.state }));
    expect(buildPrinterStatus([...printerStates(), ...other], P).state).toBe("printing");
  });

  it("works without an AMS or camera", () => {
    const r = buildPrinterStatus(printerStates({ ams: false, camera: false }), P);
    expect(r.ams).toEqual([]);
    expect(r.camera).toBe(false);
  });

  it("ignores an unavailable camera", () => {
    const states = printerStates().map((s) => (s.entity_id.startsWith("camera.") ? { ...s, state: "unavailable" } : s));
    expect(buildPrinterStatus(states, P).camera).toBe(false);
  });

  it("reports the newest last_changed", () => {
    const states = printerStates();
    states[2] = { ...states[2]!, last_changed: "2026-01-01T12:30:00+00:00" };
    expect(buildPrinterStatus(states, P).updatedAt).toBe("2026-01-01T12:30:00.000Z");
  });
});

describe("AMS colors", () => {
  it.each([
    ["#FF8800FF", "#ff8800"],
    ["FF8800FF", "#ff8800"],
    ["#ff8800", "#ff8800"],
    ["#f80", "#ff8800"],
    ["not a color", null],
    [null, null],
    [42, null],
  ])("%s -> %s", (input, out) => {
    expect(normalizeColor(input)).toBe(out);
  });
});

describe("capabilities", () => {
  it("are all false when the buttons do not exist (Developer Mode off)", () => {
    for (const st of ["running", "pause", "idle"]) expect(withStatus(st, []).capabilities).toEqual({ pause: false, resume: false, stop: false });
  });

  it("are all false when buttons exist but are unavailable", () => {
    const r = buildPrinterStatus(printerStates({ status: "running", buttons: ["pause", "resume", "stop"], buttonState: "unavailable" }), P);
    expect(r.capabilities).toEqual({ pause: false, resume: false, stop: false });
  });

  it("follow the print state when buttons work", () => {
    expect(withStatus("running").capabilities).toEqual({ pause: true, resume: false, stop: true });
    expect(withStatus("pause").capabilities).toEqual({ pause: false, resume: true, stop: true });
    expect(withStatus("idle").capabilities).toEqual({ pause: false, resume: false, stop: false });
    expect(withStatus("finish").capabilities).toEqual({ pause: false, resume: false, stop: false });
    expect(withStatus("offline").capabilities).toEqual({ pause: false, resume: false, stop: false });
  });

  it("needs each button individually", () => {
    expect(withStatus("running", ["stop"]).capabilities).toEqual({ pause: false, resume: false, stop: true });
  });
});

describe("emptyStatus", () => {
  it("is the not-configured shape", () => {
    expect(emptyStatus()).toMatchObject({ configured: false, source: "none", online: false, camera: false, ams: [] });
  });
});
