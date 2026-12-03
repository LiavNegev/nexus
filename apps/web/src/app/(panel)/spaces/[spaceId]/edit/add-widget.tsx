"use client";

import type { InstanceSummary } from "@panel/core/authz";
import type { Room } from "@panel/core/home-assistant/mapping";
import { BLOCK_TYPES, BRIEF_MODULES, moduleForBlock, type BlockType } from "@panel/core/spaces/grid";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { typeKey } from "@/components/widgets/registry";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { withInstance } from "@/lib/instance";

export interface NewBlockChoice {
  type: BlockType;
  instanceId?: string;
  config?: Record<string, unknown>;
}

const selectClass = "h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm";

/** Step 1: pick a type. Step 2: a source from the user's own and shared instances. Step 3 (smart home): the room or device. */
export function AddWidget({ instances, isAdmin, onAdd, onCancel }: { instances: InstanceSummary[]; isAdmin: boolean; onAdd: (choice: NewBlockChoice) => void; onCancel: () => void }) {
  const t = useTranslations("spaces.editor");
  const tw = useTranslations("widgets");
  const tRoot = useTranslations();
  const tCommon = useTranslations("spaces");
  const [type, setType] = useState<BlockType | null>(null);
  const [instanceId, setInstanceId] = useState("");
  const [loaded, setLoaded] = useState<{ instanceId: string; rooms: Room[] } | null>(null);
  const [pick, setPick] = useState("");
  // A brief block can show any module with a brief; the editor asks which one.
  const [briefModule, setBriefModule] = useState<(typeof BRIEF_MODULES)[number]>("calendar");

  const config = type === "brief" ? { module: briefModule } : undefined;
  const moduleId = type ? moduleForBlock(type, config) : null;
  const moduleName = moduleId === "tasks" ? tw("types.tasksList") : moduleId ? tRoot(`modules.${moduleId}.name`) : "";
  const options = moduleId ? instances.filter((i) => i.module === moduleId) : [];
  const needsPick = type === "smartHome.room" || type === "smartHome.entity";

  function choose(next: BlockType) {
    setType(next);
    setPick("");
    const first = instances.find((i) => i.module === moduleForBlock(next, next === "brief" ? { module: briefModule } : undefined));
    setInstanceId(first?.id ?? "");
  }

  function chooseBriefModule(next: (typeof BRIEF_MODULES)[number]) {
    setBriefModule(next);
    const first = instances.find((i) => i.module === moduleForBlock("brief", { module: next }));
    setInstanceId(first?.id ?? "");
  }

  // Rooms and devices come from the chosen instance's Home Assistant.
  useEffect(() => {
    if (!needsPick || !instanceId) return;
    let cancelled = false;
    fetch(withInstance("/api/v1/smart-home/rooms", instanceId))
      .then((r) => (r.ok ? (r.json() as Promise<{ rooms: Room[] }>) : { rooms: [] as Room[] }))
      .catch(() => ({ rooms: [] as Room[] }))
      .then((body) => !cancelled && setLoaded({ instanceId, rooms: body.rooms }));
    return () => {
      cancelled = true;
    };
  }, [needsPick, instanceId]);

  // Rooms of another instance (just switched) count as not loaded yet.
  const rooms = loaded?.instanceId === instanceId ? loaded.rooms : null;
  const ready = type !== null && (moduleId === null || instanceId !== "") && (!needsPick || pick !== "");

  function submit() {
    if (!type || !ready) return;
    const blockConfig = type === "smartHome.room" ? { roomId: pick } : type === "smartHome.entity" ? { entityId: pick } : type === "heading" ? { text: tw("types.heading") } : config;
    onAdd({ type, instanceId: moduleId ? instanceId : undefined, config: blockConfig });
  }

  return (
    <div className="flex flex-col gap-4 card p-4">
      <h2 className="font-semibold">{t("pickType")}</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {BLOCK_TYPES.filter((b) => b !== "server.stats" || isAdmin).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => choose(b)}
            aria-pressed={type === b}
            className={cn("cursor-pointer rounded-lg border px-3 py-2 text-start text-sm font-medium hover:bg-surface-2", type === b ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border")}
          >
            {tw(`types.${typeKey(b)}`)}
          </button>
        ))}
      </div>

      {type === "brief" && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("pickBriefModule")}
          <select className={selectClass} value={briefModule} onChange={(e) => chooseBriefModule(e.target.value as (typeof BRIEF_MODULES)[number])}>
            {BRIEF_MODULES.filter((m) => m !== "server" || isAdmin).map((m) => (
              <option key={m} value={m}>
                {tRoot(`modules.${m}.name`)}
              </option>
            ))}
          </select>
        </label>
      )}

      {type && moduleId && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("pickSource", { module: moduleName })}
          {options.length === 0 ? (
            <span className="font-normal text-muted">{t("noSource", { module: moduleName })}</span>
          ) : (
            <select className={selectClass} value={instanceId} onChange={(e) => { setInstanceId(e.target.value); setPick(""); }}>
              {options.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.permission === "owner" ? t("own") : t("sharedBy", { owner: i.owner.name })}
                </option>
              ))}
            </select>
          )}
        </label>
      )}

      {needsPick && instanceId && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {type === "smartHome.room" ? t("pickRoom") : t("pickEntity")}
          {rooms === null ? (
            <span className="font-normal text-muted">{tw("loading")}</span>
          ) : rooms.length === 0 ? (
            <span className="font-normal text-muted">{t("noRooms")}</span>
          ) : (
            <select className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{t("choose")}</option>
              {type === "smartHome.room"
                ? rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)
                : rooms.map((room) => (
                    <optgroup key={room.id} label={room.name}>
                      {room.entities.map((e) => <option key={e.entityId} value={e.entityId}>{e.name} ({e.entityId})</option>)}
                    </optgroup>
                  ))}
            </select>
          )}
        </label>
      )}

      <div className="flex gap-2">
        <Button disabled={!ready} onClick={submit}>{t("addConfirm")}</Button>
        <Button variant="ghost" onClick={onCancel}>{tCommon("cancel")}</Button>
      </div>
    </div>
  );
}
