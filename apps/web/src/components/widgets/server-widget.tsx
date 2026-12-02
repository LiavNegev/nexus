"use client";

import type { ServerStatsData } from "@panel/core/spaces/widgets";
import { useTranslations } from "next-intl";
import { formatBytes, formatPercent } from "@/lib/format";
import type { WidgetProps } from "./types";
import { ProgressBar, WidgetFrame } from "./widget-frame";

export function ServerWidget({ title, data, href }: WidgetProps<ServerStatsData>) {
  const t = useTranslations("widgets.server");
  if (!data.sampledAt) {
    return (
      <WidgetFrame title={title} href={href}>
        <p className="text-muted">{t("noSample")}</p>
      </WidgetFrame>
    );
  }
  const memPct = data.memUsed !== null && data.memTotal ? (data.memUsed / data.memTotal) * 100 : null;
  const problems = data.containers ? data.containers.unhealthy + data.containers.restarting : 0;
  return (
    <WidgetFrame title={title} href={href}>
      <div className="flex flex-col gap-2">
        <div>
          <div className="flex justify-between text-xs"><span className="text-muted">{t("cpu")}</span><span className="font-medium">{formatPercent(data.cpuPct)}</span></div>
          <ProgressBar value={data.cpuPct} />
        </div>
        <div>
          <div className="flex justify-between text-xs"><span className="text-muted">{t("memory")}</span><span className="font-medium" dir="ltr">{formatBytes(data.memUsed)} / {formatBytes(data.memTotal)}</span></div>
          <ProgressBar value={memPct} />
        </div>
        {data.tempC !== null && <p className="text-xs"><span className="text-muted">{t("temperature")} </span><span className="font-medium" dir="ltr">{Math.round(data.tempC)}°C</span></p>}
        {data.disks.map((disk) => (
          <div key={disk.label}>
            <div className="flex justify-between text-xs"><span className="truncate text-muted">{disk.label}</span><span className="font-medium" dir="ltr">{formatBytes(disk.used)} / {formatBytes(disk.total)}</span></div>
            <ProgressBar value={disk.total ? (disk.used / disk.total) * 100 : null} />
          </div>
        ))}
        <p className="text-xs">
          {data.containers ? t("containers", { running: data.containers.running, total: data.containers.total }) : t("dockerDown")}
          {problems > 0 && <span className="text-danger"> · {t("problems", { count: problems })}</span>}
        </p>
      </div>
    </WidgetFrame>
  );
}
