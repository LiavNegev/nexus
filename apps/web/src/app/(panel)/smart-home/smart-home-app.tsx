"use client";

import type { Room } from "@panel/core/home-assistant/mapping";
import type { HaConnection } from "@panel/core/home-assistant/store";
import { Settings2, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { ConnectForm } from "./connect-form";
import { EntityTile } from "./entity-tile";
import { RoomSettingsDialog } from "./room-settings-dialog";
import { useSmartHome } from "./use-smart-home";

type Access = "owner" | "edit" | "view";

function Notice({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <Card className="flex max-w-xl flex-col items-start gap-2">
      <p className="font-semibold">{title}</p>
      {hint && <p className="text-sm text-muted">{hint}</p>}
      {action}
    </Card>
  );
}

export function SmartHomeApp({ instance, access, initialConnection }: { instance: string | null; access: Access; initialConnection: HaConnection }) {
  const t = useTranslations("smartHome");
  const tModule = useTranslations("modules.smartHome");
  const home = useSmartHome(instance, initialConnection);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isOwner = access === "owner";
  const canEdit = access !== "view";
  const visible = home.rooms.filter((r) => !r.hidden);
  const roomName = (room: Room) => (room.id === "unassigned" && room.name === "Unassigned" ? t("unassigned") : room.name);

  let body: React.ReactNode;
  if (!home.connection.configured) {
    body = isOwner ? <ConnectForm onConnect={home.connect} /> : <Notice title={t("notConnectedViewer")} />;
  } else if (home.phase === "idle" || home.phase === "loading") {
    body = <p role="status" className="text-muted">{t("loading")}</p>;
  } else if (home.phase === "unreachable" || home.phase === "unauthorized" || home.phase === "error") {
    const key = home.phase === "error" ? "failed" : home.phase;
    body = (
      <Notice
        title={t(key)}
        hint={key === "failed" ? undefined : t(`${key}Hint`)}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={home.load}>{t("retry")}</Button>
            {isOwner && home.phase === "unauthorized" && (
              <Button variant="ghost" onClick={() => void home.disconnect()}>{t("disconnect")}</Button>
            )}
          </div>
        }
      />
    );
  } else if (home.rooms.length === 0) {
    body = <Notice title={t("empty")} hint={t("emptyHint")} />;
  } else {
    body = (
      <div className="flex flex-col gap-6">
        {visible.map((room) => (
          <section key={room.id} aria-labelledby={`room-${room.id}`}>
            <h2 id={`room-${room.id}`} className="mb-2 text-lg font-semibold">{roomName(room)}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
              {room.entities.map((entity) => (
                <EntityTile key={entity.entityId} entity={entity} run={home.runAction} />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-page-title">{tModule("name")}</h1>
          {home.connection.configured && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
              <span dir="ltr">{home.connection.url}</span>
              {home.connection.haVersion && <span>{t("version", { version: home.connection.haVersion })}</span>}
              {home.live && <span className="font-medium text-accent-ink">{t("live")}</span>}
              {!canEdit && <span>{t("viewOnly")}</span>}
            </p>
          )}
        </div>
        {home.connection.configured && (
          <div className="flex gap-2">
            {canEdit && home.phase === "ready" && home.rooms.length > 0 && (
              <Button variant="outline" onClick={() => setSettingsOpen(true)}>
                <Settings2 aria-hidden className="size-4" />
                {t("rooms.settings")}
              </Button>
            )}
            {isOwner && (
              <Button
                variant="ghost"
                onClick={() => {
                  if (window.confirm(t("disconnectConfirm"))) void home.disconnect();
                }}
              >
                <Unplug aria-hidden className="size-4" />
                {t("disconnect")}
              </Button>
            )}
          </div>
        )}
      </div>

      {home.actionError && (
        <p role="alert" className="rounded-lg bg-warning-soft px-4 py-2.5 text-sm font-medium text-warning">{t("actionFailed")}</p>
      )}
      {body}
      {settingsOpen && <RoomSettingsDialog rooms={home.rooms} updateRoom={home.updateRoom} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
