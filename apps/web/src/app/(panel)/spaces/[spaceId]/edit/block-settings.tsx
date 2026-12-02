"use client";

import type { Room } from "@panel/core/home-assistant/mapping";
import type { LayoutBlock } from "@panel/core/spaces/grid";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui";
import { withInstance } from "@/lib/instance";

type Field =
  | { key: string; kind: "boolean" }
  | { key: string; kind: "integer"; min: number; max: number; fallback: number }
  | { key: string; kind: "text"; max: number; required?: boolean };

/** Config fields per block type: the same keys and limits as contracts/layout.schema.json. */
const FIELDS: Record<string, Field[]> = {
  heading: [{ key: "text", kind: "text", max: 120, required: true }],
  "shopping.list": [{ key: "showChecked", kind: "boolean" }],
  "calendar.agenda": [{ key: "days", kind: "integer", min: 1, max: 14, fallback: 3 }],
  "tasks.list": [{ key: "taskListId", kind: "text", max: 200 }, { key: "showCompleted", kind: "boolean" }],
  "printer.status": [{ key: "showCamera", kind: "boolean" }],
};

/** Title and the type-specific settings of the selected block. */
export function BlockSettings({ block, onChange }: { block: LayoutBlock; onChange: (patch: { title?: string | null; config?: Record<string, unknown> }) => void }) {
  const t = useTranslations("spaces.editor");
  const fields = FIELDS[block.type] ?? [];
  const config = block.config ?? {};
  const setConfig = (key: string, value: unknown, keepEmpty = false) => {
    const next = { ...config };
    if (value === undefined || (value === "" && !keepEmpty) || value === false) delete next[key];
    else next[key] = value;
    onChange({ config: next });
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("titleLabel")}
        <Input value={block.title ?? ""} maxLength={80} placeholder={t("titlePlaceholder")} onChange={(e) => onChange({ title: e.target.value || null })} />
      </label>
      {fields.map((field) => {
        const label = t(`config.${field.key}`);
        if (field.kind === "boolean") {
          return (
            <label key={field.key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={config[field.key] === true} onChange={(e) => setConfig(field.key, e.target.checked)} />
              {label}
            </label>
          );
        }
        if (field.kind === "integer") {
          const value = typeof config[field.key] === "number" ? (config[field.key] as number) : field.fallback;
          return (
            <label key={field.key} className="flex flex-col gap-1 text-sm font-medium">
              {label}
              <Input type="number" min={field.min} max={field.max} value={value} onChange={(e) => setConfig(field.key, Math.max(field.min, Math.min(field.max, Math.round(Number(e.target.value) || field.fallback))))} />
            </label>
          );
        }
        return (
          <label key={field.key} className="flex flex-col gap-1 text-sm font-medium">
            {label}
            <Input
              value={typeof config[field.key] === "string" ? (config[field.key] as string) : ""}
              maxLength={field.max}
              required={field.required}
              // An empty required text stays in the layout; the editor blocks saving until it is filled.
              onChange={(e) => setConfig(field.key, e.target.value, field.required)}
            />
          </label>
        );
      })}
      {(block.type === "smartHome.room" || block.type === "smartHome.entity") && block.source && <HomePicker block={block} onChange={onChange} />}
    </div>
  );
}

/** Change which room or device a smart home block shows. */
function HomePicker({ block, onChange }: { block: LayoutBlock; onChange: (patch: { config: Record<string, unknown> }) => void }) {
  const t = useTranslations("spaces.editor");
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const isRoom = block.type === "smartHome.room";
  const current = String(block.config?.[isRoom ? "roomId" : "entityId"] ?? "");
  const instanceId = block.source?.instanceId ?? null;
  useEffect(() => {
    let cancelled = false;
    fetch(withInstance("/api/v1/smart-home/rooms", instanceId))
      .then((r) => (r.ok ? (r.json() as Promise<{ rooms: Room[] }>) : { rooms: [] as Room[] }))
      .catch(() => ({ rooms: [] as Room[] }))
      .then((body) => !cancelled && setRooms(body.rooms));
    return () => {
      cancelled = true;
    };
  }, [instanceId]);
  if (rooms === null || rooms.length === 0) return null;
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {isRoom ? t("pickRoom") : t("pickEntity")}
      <select className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm" value={current} onChange={(e) => onChange({ config: { [isRoom ? "roomId" : "entityId"]: e.target.value } })}>
        {isRoom
          ? rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)
          : rooms.map((room) => (
              <optgroup key={room.id} label={room.name}>
                {room.entities.map((e) => <option key={e.entityId} value={e.entityId}>{e.name} ({e.entityId})</option>)}
              </optgroup>
            ))}
      </select>
    </label>
  );
}
