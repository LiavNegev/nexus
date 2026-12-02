"use client";

import type { Space } from "@panel/core/spaces/store";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { SpaceGrid } from "@/components/widgets/space-grid";
import { useWidgetData } from "@/components/widgets/use-widget-data";
import { Button } from "@/components/ui";

export function SpaceView({ space }: { space: Space }) {
  const t = useTranslations("spaces");
  const locale = useLocale();
  const { data, reload, updatedAt } = useWidgetData(space.layout.blocks);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link href="/spaces" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
            <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t("back")}
          </Link>
          <h1 className="truncate text-2xl font-bold">{space.name}</h1>
        </div>
        <div className="flex items-center gap-3">
          {updatedAt && <span className="text-xs text-muted">{t("refreshed", { time: new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(updatedAt) })}</span>}
          <Link href={`/spaces/${space.id}/edit`}>
            <Button variant="outline"><Pencil aria-hidden className="size-4" />{t("edit")}</Button>
          </Link>
        </div>
      </div>
      {space.layout.blocks.length === 0 ? <p className="text-muted">{t("emptySpace")}</p> : <SpaceGrid layout={space.layout} data={data} reload={() => void reload()} />}
    </div>
  );
}
