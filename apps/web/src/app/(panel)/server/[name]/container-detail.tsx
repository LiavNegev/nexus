"use client";

import { ArrowRight, ArrowUpCircle } from "lucide-react";
import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppIconView } from "@/components/app-icon";
import { Card } from "@/components/ui";
import { formatBytes, formatPercent, relativeTime } from "@/lib/format";
import type { ServerOverview } from "@/lib/server-data";
import { ContainerActions } from "../container-actions";
import { ContainerStatus } from "../container-status";
import { HistoryCharts } from "../history-charts";
import { containerIssueState } from "../issues-section";
import { useServerOverview } from "../use-server-data";
import { LogViewer } from "./log-viewer";

export function ContainerDetail({ name, initial }: { name: string; initial: ServerOverview }) {
  const t = useTranslations("server");
  const format = useFormatter();
  const now = useNow({ updateInterval: 10_000 });
  const { overview, refresh } = useServerOverview(initial);
  const container = overview.containers.find((c) => c.name === name);
  const { muted } = containerIssueState(overview.issues, name);

  const back = (
    <Link href="/server" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-text">
      <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
      {t("back")}
    </Link>
  );

  if (!container) {
    return (
      <div className="flex flex-col gap-5">
        {back}
        <h1 className="text-2xl font-bold" dir="ltr">
          {name}
        </h1>
        <Card className="text-muted">{overview.dockerOk ? t("logsEmpty") : t("dockerDown")}</Card>
      </div>
    );
  }

  const since =
    container.state === "running" && container.startedAt
      ? t("startedAgo", { time: relativeTime(format, new Date(container.startedAt), now) })
      : container.finishedAt
        ? t("stoppedAgo", { time: relativeTime(format, new Date(container.finishedAt), now) })
        : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        {back}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AppIconView icon={container.icon} size={44} className="text-3xl" />
            <div className="min-w-0">
              <h1 className="text-start text-2xl font-bold wrap-anywhere" dir="ltr">
                {container.name}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <ContainerStatus container={container} muted={muted} />
                {since && (
                  <span className="text-sm text-muted" suppressHydrationWarning>
                    {since}
                  </span>
                )}
              </div>
            </div>
          </div>
          <ContainerActions container={container} onDone={refresh} />
        </div>
      </div>

      {container.updateAvailable && (
        <Card className="flex flex-wrap items-center gap-3 border-accent/40 bg-accent/5">
          <ArrowUpCircle aria-hidden className="size-5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{t("updateAvailableTitle")}</div>
            <div className="text-sm text-muted">{container.storeApp
                ? t("updateInStore")
                : t.rich("updateByHand", {
                    code: (chunks) => (
                      <code dir="ltr" className="rounded bg-surface-2 px-1 font-mono text-xs">
                        {chunks}
                      </code>
                    ),
                  })}</div>
          </div>
          {container.storeApp && (
            <Link href={`/apps/${encodeURIComponent(container.storeApp)}`} className="inline-flex items-center gap-0.5 text-sm font-medium text-text underline-offset-4 hover:underline">
              {t("openInStore")}
            </Link>
          )}
        </Card>
      )}

      <section className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Card className="grid grid-cols-2 gap-4">
          <Fact label={t("cpu")}>{formatPercent(container.cpuPct, 1)}</Fact>
          <Fact label={t("memory")}>{formatBytes(container.memUsed)}</Fact>
          <Fact label={t("restarts")}>{container.restartCount}</Fact>
          <Fact label={t("restartPolicy")}>
            <span dir="ltr">{container.restartPolicy}</span>
          </Fact>
        </Card>
        <Card className="grid gap-4 sm:grid-cols-2">
          <Fact label={t("image")}>
            <span className="break-all" dir="ltr">
              {container.image}
            </span>
          </Fact>
          <Fact label={t("stack")}>
            <span dir="ltr">{container.project ?? "–"}</span>
          </Fact>
          <Fact label={t("ports")} className="sm:col-span-2">
            <span dir="ltr">{container.ports.length ? container.ports.join(", ") : "–"}</span>
          </Fact>
        </Card>
      </section>

      <HistoryCharts container={container.name} />

      <LogViewer name={container.name} running={container.state === "running"} />
    </div>
  );
}

function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-0.5 font-medium font-mono tabular-nums">{children}</div>
    </div>
  );
}
