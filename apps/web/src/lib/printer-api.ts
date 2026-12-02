import type { PrinterAction, PrinterStatus } from "@panel/core/printer/bambu";

/** Browser-side calls to /api/v1/printer. `instance` is the shared instance id, or null for your own. */

const BASE = "/api/v1/printer";

export type PrinterApiError = "ha_unreachable" | "ha_unauthorized" | "capability_unavailable" | "printer_not_found" | "ha_not_connected" | "invalid_body" | "failed";
export type PrinterResult<T> = { ok: true; data: T } | { ok: false; error: PrinterApiError };

export function printerUrl(path: string, instance: string | null, extra?: Record<string, string>): string {
  const params = new URLSearchParams(extra);
  if (instance) params.set("instance", instance);
  const query = params.toString();
  return BASE + path + (query ? `?${query}` : "");
}

async function call<T>(path: string, instance: string | null, init?: { method: string; body?: unknown }): Promise<PrinterResult<T>> {
  try {
    const response = await fetch(printerUrl(path, instance), {
      method: init?.method ?? "GET",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.ok) return { ok: true, data: json as T };
    const known: PrinterApiError[] = ["ha_unreachable", "ha_unauthorized", "capability_unavailable", "printer_not_found", "ha_not_connected", "invalid_body"];
    return { ok: false, error: known.find((k) => k === json.error) ?? "failed" };
  } catch {
    return { ok: false, error: "ha_unreachable" };
  }
}

export const getStatus = (instance: string | null) => call<PrinterStatus>("", instance);
export const discover = (instance: string | null) => call<{ printers: Array<{ entityPrefix: string; name: string }> }>("/discover", instance);
export const saveSettings = (instance: string | null, entityPrefix: string) => call<PrinterStatus>("/settings", instance, { method: "PUT", body: { entityPrefix } });
export const runAction = (instance: string | null, action: PrinterAction) => call<PrinterStatus>("/actions", instance, { method: "POST", body: { action } });
