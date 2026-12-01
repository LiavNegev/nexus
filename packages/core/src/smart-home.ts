/**
 * Contract a smart-home backend must implement to plug into the panel.
 * Nothing implements it yet; a Home Assistant adapter is the intended first one.
 */

export interface ExternalDevice {
  externalId: string;
  name: string;
  kind: "light" | "cover" | "climate" | "vacuum" | "sensor" | "switch" | "other";
  /** Backend-specific state, e.g. { on: true, brightness: 180 }. */
  state: Record<string, unknown>;
}

export interface SmartHomeAdapter {
  readonly id: string;
  /** Discover devices known to the backend. */
  listDevices(): Promise<ExternalDevice[]>;
  getDevice(externalId: string): Promise<ExternalDevice | null>;
  /** Run a command such as "turn_on" or "set_temperature". */
  execute(externalId: string, command: string, params?: Record<string, unknown>): Promise<void>;
}
