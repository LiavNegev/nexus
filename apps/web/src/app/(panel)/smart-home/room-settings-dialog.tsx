"use client";

import type { Room } from "@panel/core/home-assistant/mapping";
import { ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button, Input } from "@/components/ui";

type Patch = { name?: string | null; sortOrder?: number; hidden?: boolean };

/** Rename, hide and reorder rooms. Only Nexus's own display settings change, never Home Assistant. */
export function RoomSettingsDialog({ rooms, updateRoom, onClose }: { rooms: Room[]; updateRoom: (roomId: string, patch: Patch) => Promise<boolean>; onClose: () => void }) {
  const t = useTranslations("smartHome");
  const opened = useRef(false);
  const [busy, setBusy] = useState(false);
  const attach = (el: HTMLDialogElement | null) => {
    if (el && !opened.current) {
      opened.current = true;
      el.showModal();
    }
  };
  const label = (room: Room) => (room.id === "unassigned" && room.name === "Unassigned" ? t("unassigned") : room.name);

  const move = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rooms.length) return;
    const order = rooms.map((r) => r.id);
    [order[index], order[target]] = [order[target]!, order[index]!];
    setBusy(true);
    // Renumber 0..n-1 so the order is explicit; only rooms whose number changed are sent.
    for (const [position, id] of order.entries()) {
      if (rooms.find((r) => r.id === id)!.sortOrder !== position) await updateRoom(id, { sortOrder: position });
    }
    setBusy(false);
  };

  return (
    <dialog ref={attach} onClose={onClose} className="m-auto max-h-[92dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50">
      <h2 className="text-lg font-semibold">{t("rooms.title")}</h2>
      <p className="mt-1 mb-4 text-sm text-muted">{t("rooms.hint")}</p>
      <ul className="flex flex-col gap-2">
        {rooms.map((room, index) => (
          <li key={room.id} className="flex items-center gap-2">
            <div className="flex flex-col">
              <button type="button" aria-label={t("rooms.moveUp")} disabled={busy || index === 0} onClick={() => void move(index, -1)} className="cursor-pointer text-muted hover:text-text disabled:opacity-30">
                <ChevronUp aria-hidden className="size-4" />
              </button>
              <button type="button" aria-label={t("rooms.moveDown")} disabled={busy || index === rooms.length - 1} onClick={() => void move(index, 1)} className="cursor-pointer text-muted hover:text-text disabled:opacity-30">
                <ChevronDown aria-hidden className="size-4" />
              </button>
            </div>
            <Input
              aria-label={t("rooms.rename")}
              defaultValue={label(room)}
              maxLength={80}
              onBlur={(e) => {
                const value = e.target.value.trim();
                if (value !== label(room)) void updateRoom(room.id, { name: value || null });
              }}
            />
            <Button variant="outline" className="shrink-0 px-3" onClick={() => void updateRoom(room.id, { hidden: !room.hidden })} aria-label={room.hidden ? t("rooms.show") : t("rooms.hide")} title={room.hidden ? t("rooms.show") : t("rooms.hide")}>
              {room.hidden ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-end">
        <Button variant="outline" onClick={onClose}>{t("rooms.close")}</Button>
      </div>
    </dialog>
  );
}
