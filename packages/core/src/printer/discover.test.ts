import { describe, expect, it } from "vitest";
import { state } from "../home-assistant/fake-ha.testutil";
import { discoverPrinters } from "./discover";
import { P, printerStates } from "./fixtures.testutil";

describe("discoverPrinters", () => {
  it("finds a printer by its status sensor and names it from the friendly name", () => {
    expect(discoverPrinters([...printerStates(), state("light.kitchen", "on")])).toEqual([{ entityPrefix: P, name: "A1" }]);
  });

  it("finds several printers, sorted by name", () => {
    const second = printerStates().map((s) => ({ ...s, entity_id: s.entity_id.replace(P, "x1c_0123"), attributes: { friendly_name: s.attributes.friendly_name?.toString().replace("A1", "Big X1C") } }));
    expect(discoverPrinters([...printerStates(), ...second]).map((p) => p.entityPrefix)).toEqual([P, "x1c_0123"]);
  });

  it("falls back to the prefix when there is no friendly name, and to print_progress", () => {
    expect(discoverPrinters([state("sensor.p1s_print_progress", "3")])).toEqual([{ entityPrefix: "p1s", name: "p1s" }]);
  });

  it("returns nothing when there is no Bambu entity", () => {
    expect(discoverPrinters([state("sensor.temp", "20"), state("binary_sensor.x_print_status", "on")])).toEqual([]);
  });

  it("returns each printer once", () => {
    expect(discoverPrinters(printerStates())).toHaveLength(1);
  });
});
