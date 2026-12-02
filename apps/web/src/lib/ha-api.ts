import type { Entity, Room } from "@panel/core/home-assistant/mapping";
import type { HaConnection } from "@panel/core/home-assistant/store";

/** Browser-side calls to /api/v1/smart-home. `instance` is the shared instance id, or null for your own. */

const BASE = "/api/v1/smart-home";

export type HaApiError = "ha_unreachable" | "ha_unauthorized" | "invalid_url" | "invalid_body" | "not_found" | "failed";
export type HaResult<T> = { ok: true; data: T } | { ok: false; error: HaApiError };

export function haUrl(path: string, instance: string | null): string {
  return BASE + path + (instance ? `?instance=${encodeURIComponent(instance)}` : "");
}

async function call<T>(path: string, instance: string | null, init?: { method: string; body?: unknown }): Promise<HaResult<T>> {
  try {
    const response = await fetch(haUrl(path, instance), {
      method: init?.method ?? "GET",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (response.status === 204) return { ok: true, data: undefined as T };
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.ok) return { ok: true, data: json as T };
    const known: HaApiError[] = ["ha_unreachable", "ha_unauthorized", "invalid_url", "invalid_body", "not_found"];
    return { ok: false, error: known.find((k) => k === json.error) ?? "failed" };
  } catch {
    return { ok: false, error: "ha_unreachable" };
  }
}

export const getConnection = (instance: string | null) => call<HaConnection>("/connection", instance);
export const getRooms = (instance: string | null) => call<{ rooms: Room[] }>("/rooms", instance);
export const saveConnection = (instance: string | null, body: { url: string; token: string }) => call<HaConnection>("/connection", instance, { method: "PUT", body });
export const deleteConnection = (instance: string | null) => call<void>("/connection", instance, { method: "DELETE" });
export const patchRoom = (instance: string | null, roomId: string, body: { name?: string | null; sortOrder?: number; hidden?: boolean }) =>
  call<Room>(`/rooms/${encodeURIComponent(roomId)}`, instance, { method: "PATCH", body });
export const runEntityAction = (instance: string | null, entityId: string, action: string, value?: number | string | null) =>
  call<Entity>(`/entities/${encodeURIComponent(entityId)}/actions`, instance, { method: "POST", body: value === undefined ? { action } : { action, value } });
