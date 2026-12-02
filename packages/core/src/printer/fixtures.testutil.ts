import type { HaState } from "../home-assistant/client";
import { state } from "../home-assistant/fake-ha.testutil";

export const P = "a1_01p00a123456789";

export interface FixtureOptions {
  status?: string;
  remaining?: { value: string; unit: string };
  buttons?: Array<"pause" | "resume" | "stop">;
  buttonState?: string;
  camera?: boolean;
  ams?: boolean;
}

/** A realistic ha-bambulab entity set for one A1. */
export function printerStates(o: FixtureOptions = {}): HaState[] {
  const s = (domain: string, name: string, value: string, attrs: Record<string, unknown> = {}) =>
    state(`${domain}.${P}_${name}`, value, { friendly_name: `A1 ${name.replace(/_/g, " ")}`, ...attrs });
  const out: HaState[] = [
    s("sensor", "print_status", o.status ?? "running", { friendly_name: "A1 Print Status" }),
    s("sensor", "print_progress", "42", { unit_of_measurement: "%" }),
    s("sensor", "remaining_time", o.remaining?.value ?? "95", { unit_of_measurement: o.remaining?.unit ?? "min" }),
    s("sensor", "current_stage", "printing"),
    s("sensor", "current_layer", "120"),
    s("sensor", "total_layer_count", "300"),
    s("sensor", "nozzle_temperature", "215.4", { unit_of_measurement: "°C" }),
    s("sensor", "target_nozzle_temperature", "220"),
    s("sensor", "bed_temperature", "59.8"),
    s("sensor", "target_bed_temperature", "60"),
    s("sensor", "task_name", "benchy.gcode.3mf"),
  ];
  if (o.ams !== false) {
    out.push(
      s("sensor", "ams_lite_tray_1", "PLA", { color: "#FF0000FF", type: "PLA", name: "Bambu PLA Basic", remain: 80, active: true }),
      s("sensor", "ams_lite_tray_2", "PETG", { color: "00FF00", type: "PETG", remain: -1, active: false }),
    );
  }
  if (o.camera !== false) out.push(s("camera", "camera", "idle"));
  for (const b of o.buttons ?? []) out.push(s("button", b, o.buttonState ?? "unknown"));
  return out;
}
