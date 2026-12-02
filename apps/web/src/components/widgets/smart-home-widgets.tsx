"use client";

import type { Entity, Room } from "@panel/core/home-assistant/mapping";
import { useTranslations } from "next-intl";
import { EntityTile } from "@/app/(panel)/smart-home/entity-tile";
import { withInstance } from "@/lib/instance";
import type { WidgetProps } from "./types";
import { WidgetFrame } from "./widget-frame";

/** Runs an entity action on the block's instance; the tile's controls only show what the server allows. */
function useRun(instanceId: string | null | undefined, reload: () => void) {
  return async (entityId: string, action: string, value?: number | string | null) => {
    try {
      const response = await fetch(withInstance(`/api/v1/smart-home/entities/${encodeURIComponent(entityId)}/actions`, instanceId ?? null), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(value === undefined ? {} : { value }) }),
      });
      if (response.ok) reload();
      return response.ok;
    } catch {
      return false;
    }
  };
}

function Tile({ entity, run }: { entity: Entity; run: ReturnType<typeof useRun> }) {
  return <EntityTile entity={entity} run={run} />;
}

export function RoomWidget({ block, data, href, reload }: WidgetProps<Room>) {
  const t = useTranslations("widgets.smartHome");
  const run = useRun(block.source?.instanceId, reload);
  return (
    <WidgetFrame title={block.title || data.name} href={href}>
      {data.entities.length === 0 ? (
        <p className="text-muted">{t("noEntities")}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {data.entities.map((entity) => (
            <Tile key={entity.entityId} entity={entity} run={run} />
          ))}
        </div>
      )}
    </WidgetFrame>
  );
}

export function EntityWidget({ block, data, href, reload }: WidgetProps<Entity>) {
  const run = useRun(block.source?.instanceId, reload);
  return (
    <WidgetFrame title={block.title || data.name} href={href}>
      <Tile entity={data} run={run} />
    </WidgetFrame>
  );
}
