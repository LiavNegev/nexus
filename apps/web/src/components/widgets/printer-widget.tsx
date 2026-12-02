"use client";

import type { PrinterStatus } from "@panel/core/printer/bambu";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { printerUrl } from "@/lib/printer-api";
import type { WidgetProps } from "./types";
import { ProgressBar, WidgetFrame } from "./widget-frame";

const temp = (t: { current?: number | null; target?: number | null } | undefined) => (t?.current === null || t?.current === undefined ? "–" : `${Math.round(t.current)}°`);

export function PrinterWidget({ block, title, data, href }: WidgetProps<PrinterStatus>) {
  const t = useTranslations("printer");
  const tw = useTranslations("widgets.printer");
  // The snapshot URL changes with every data refresh, so the picture stays fresh.
  const [stamp] = useState(() => Date.now());
  const showCamera = block.config?.showCamera === true && data.camera;
  if (!data.configured) {
    return (
      <WidgetFrame title={title} href={href}>
        <p className="text-muted">{tw("notConfigured")}</p>
      </WidgetFrame>
    );
  }
  const left = data.remainingMinutes;
  return (
    <WidgetFrame title={title} href={href}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{t(`state.${data.state}`)}</span>
          {left !== null && left !== undefined && <span className="text-xs text-muted">{t("minutes", { minutes: left })}</span>}
        </div>
        {data.jobName && <p className="truncate text-muted">{data.jobName}</p>}
        <ProgressBar value={data.progress} />
        <div className="flex gap-4 text-xs text-muted" dir="ltr">
          <span>{t("nozzle")} {temp(data.temperatures.nozzle)}</span>
          <span>{t("bed")} {temp(data.temperatures.bed)}</span>
        </div>
        {showCamera && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={printerUrl("/camera", block.source?.instanceId ?? null, { t: String(stamp) })} alt={t("cameraAlt")} className="aspect-video w-full rounded-lg bg-surface-2 object-contain" />
        )}
      </div>
    </WidgetFrame>
  );
}
