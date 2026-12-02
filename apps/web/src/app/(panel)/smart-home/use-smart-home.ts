"use client";

import type { Entity, Room } from "@panel/core/home-assistant/mapping";
import type { HaConnection } from "@panel/core/home-assistant/store";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "@/lib/ha-api";

export type Phase = "idle" | "loading" | "ready" | "unreachable" | "unauthorized" | "error";

/** Replaces one entity (matched by id) in every room. Exported for tests. */
export function mergeEntity(rooms: Room[], entity: Entity): Room[] {
  return rooms.map((room) =>
    room.entities.some((e) => e.entityId === entity.entityId)
      ? { ...room, entities: room.entities.map((e) => (e.entityId === entity.entityId ? entity : e)) }
      : room,
  );
}

export function useSmartHome(instance: string | null, initialConnection: HaConnection) {
  const [connection, setConnection] = useState(initialConnection);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [phase, setPhase] = useState<Phase>(initialConnection.configured ? "loading" : "idle");
  const [live, setLive] = useState(false);
  const [actionError, setActionError] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // `reload` changes to ask for a fresh load (the "try again" button).
  const [reload, setReload] = useState(0);
  const configured = connection.configured;
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void api.getRooms(instance).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setRooms(result.data.rooms);
        setPhase("ready");
      } else {
        setPhase(result.error === "ha_unauthorized" ? "unauthorized" : result.error === "ha_unreachable" ? "unreachable" : "error");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [configured, instance, reload]);

  const load = useCallback(() => {
    setPhase("loading");
    setReload((n) => n + 1);
  }, []);

  // Live updates: the server keeps one Home Assistant socket and relays state changes.
  useEffect(() => {
    if (!configured || phase !== "ready") return;
    const source = new EventSource(api.haUrl("/events", instance));
    source.onopen = () => setLive(true);
    source.onerror = () => setLive(false);
    source.addEventListener("state", (event) => {
      try {
        const entity = JSON.parse((event as MessageEvent<string>).data) as Entity;
        setRooms((current) => mergeEntity(current, entity));
      } catch {
        // ignore a malformed event
      }
    });
    return () => {
      source.close();
      setLive(false);
    };
  }, [configured, phase, instance]);

  const runAction = useCallback(
    async (entityId: string, action: string, value?: number | string | null) => {
      setActionError(false);
      const result = await api.runEntityAction(instance, entityId, action, value);
      if (!alive.current) return false;
      if (result.ok) {
        setRooms((current) => mergeEntity(current, result.data));
        return true;
      }
      setActionError(true);
      return false;
    },
    [instance],
  );

  const connect = useCallback(
    async (url: string, token: string) => {
      const result = await api.saveConnection(instance, { url, token });
      if (result.ok) {
        setPhase("loading");
        setConnection(result.data);
      }
      return result;
    },
    [instance],
  );

  const disconnect = useCallback(async () => {
    const result = await api.deleteConnection(instance);
    if (result.ok) {
      setConnection({ configured: false, url: null, status: "not_configured", haVersion: null, lastError: null });
      setRooms([]);
      setPhase("idle");
    }
  }, [instance]);

  const updateRoom = useCallback(
    async (roomId: string, patch: { name?: string | null; sortOrder?: number; hidden?: boolean }) => {
      const result = await api.patchRoom(instance, roomId, patch);
      if (result.ok && alive.current) {
        setRooms((current) =>
          current.map((r) => (r.id === roomId ? { ...result.data } : r)).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
        );
      }
      return result.ok;
    },
    [instance],
  );

  return { connection, rooms, phase, live, actionError, load, runAction, connect, disconnect, updateRoom };
}
