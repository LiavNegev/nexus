"use client";

import { ArrowUpCircle, Power } from "lucide-react";
import Link from "next/link";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { stackIconFor } from "@panel/core/app-icons";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppIconView } from "@/components/app-icon";
import { SegmentedMeter } from "@/components/segmented-meter";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatBytes, formatDuration, formatPercent, relativeTime } from "@/lib/format";
import type { ContainerView, ServerOverview } from "@/lib/server-data";
import { ContainerActions } from "./container-actions";
import { ContainerStatus } from "./container-status";
import { HistoryCharts } from "./history-charts";
import { JobPanel } from "./job-panel";
import { PowerDialog } from "./power-menu";
import { UpdatesSection } from "./updates-section";
import { useServerControl } from "./use-server-control";
import { useServerOverview } from "./use-server-data";

// The worker samples every 30 seconds; after three misses the numbers are called stale.
const STALE_MS = 100_000;

export function ServerDashboard({ initial }: { initial: ServerOverview }) {
  const t = useTranslations("server");
  const tModule = useTranslations("modules.server");
  const format = useFormatter();
  const locale = useLocale();
  const now = useNow({ updateInterval: 10_000 });
  const { overview, refresh } = useServerOverview(initial);
  const { host, containers } = overview;
  const control = useServerControl(refresh);
  const [power, setPower] = useState(false);

  const sampledAt = host ? new Date(host.sampledAt) : null;
  const stale = sampledAt !== null && now.getTime() - sampledAt.getTime() > STALE_MS;
  const memPct = host?.memUsed && host.memTotal ? (host.memUsed / host.memTotal) * 100 : null;

  const [sort, setSortMode] = useSortMode();
  const order = useStableOrder(containers, sort);
  const setSort = (mode: SortMode) => {
    setSortMode(mode);
    order.reset(mode);
  };
  const groups = sort === "stack" ? groupByProject(containers) : [[null, order.apply(containers)] as [string | null, ContainerView[]]];
  const running = containers.filter((c) => c.state === "running").length;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="type-page-title">{tModule("name")}</h1>
          {/* Relative times differ by a second between server and browser render. */}
          <p className="mt-1 text-sm text-muted" suppressHydrationWarning>
            {sampledAt ? t("updated", { time: relativeTime(format, sampledAt, now) }) : t("waiting")}
          </p>
        </div>
        <Button variant="outline" className="shrink-0 whitespace-nowrap" disabled={!control.updates?.host.available || control.busy} onClick={() => setPower(true)}>
          <Power aria-hidden className="size-4" />
          {t("control.power.open")}
        </Button>
      </div>
      {power && <PowerDialog control={control} onClose={() => setPower(false)} />}

      <JobPanel control={control} />

      {stale && sampledAt && <Banner tone="danger">{t("stale", { time: relativeTime(format, sampledAt, now) })}</Banner>}
      {!overview.dockerOk && <Banner tone="danger">{t("dockerDown")}</Banner>}

      {host && (
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label={t("cpu")} value={formatPercent(host.cpuPct)} detail={t("cores", { count: host.cpuCount })} meter={host.cpuPct} />
          <StatTile
            label={t("memory")}
            value={formatBytes(host.memUsed)}
            detail={t("ofTotal", { total: formatBytes(host.memTotal) })}
            meter={memPct}
          />
          <StatTile
            label={t("temperature")}
            value={host.tempC === null ? "–" : `${Math.round(host.tempC)}°C`}
            // 30–90 °C scale. CPUs throttle near 90 °C; 75 °C and up is worth a look.
            meter={host.tempC}
            scale={{ min: 30, max: 90, warnAt: 75, dangerAt: 85 }}
          />
          <StatTile
            label={t("uptime")}
            value={formatDuration(host.uptimeS, locale)}
            detail={host.load1 === null ? undefined : t("load", { value: host.load1.toFixed(2) })}
          />
        </section>
      )}

      {host && host.disks.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("disks")}</h2>
          <Card className="flex flex-col gap-4">
            {host.disks.map((disk) => {
              const pct = disk.total > 0 ? (disk.used / disk.total) * 100 : 0;
              return (
                <div key={disk.label}>
                  <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                    <span className="font-medium">{disk.label === "root" ? t("diskRoot") : disk.label}</span>
                    {disk.notMounted ? (
                      <span className="font-medium text-danger">{t("diskNotMounted")}</span>
                    ) : (
                      <span className="text-muted">
                        {formatBytes(disk.used)} {t("ofTotal", { total: formatBytes(disk.total) })} ·{" "}
                        {t("free", { size: formatBytes(disk.total - disk.used) })}
                      </span>
                    )}
                  </div>
                  {!disk.notMounted && (
                    <div className="flex items-center gap-3">
                      <SegmentedMeter value={pct} label={`${disk.label} ${formatPercent(pct)}`} className="flex-1" />
                      <span className="w-12 shrink-0 text-end font-mono text-sm tabular-nums">{formatPercent(pct)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        </section>
      )}

      <HistoryCharts cpuMax={100} />

      <UpdatesSection control={control} containers={containers} onPower={() => setPower(true)} />

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-semibold">{t("containers")}</h2>
            {overview.dockerOk && <span className="text-sm text-muted">{t("summary", { running, total: containers.length })}</span>}
          </div>
          <div className="flex rounded-full border border-border bg-surface p-0.5" role="radiogroup" aria-label={t("sort.label")}>
            {SORT_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={sort === mode}
                onClick={() => setSort(mode)}
                className={cn("cursor-pointer glow rounded-full px-3 py-1 text-xs font-medium transition", sort === mode ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
              >
                {t(`sort.${mode}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          {groups.map(([project, items]) => (
            <Card key={project ?? ""} className="p-0">
              {sort === "stack" && (
                <h3 className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-semibold text-muted" dir="auto">
                  <StackIcon project={project} containers={items} />
                  {project ?? t("standalone")}
                </h3>
              )}
              <ul className="divide-y divide-border">
                {items.map((c) => (
                  <ContainerRow key={c.id} container={c} onChanged={refresh} />
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

type SortMode = "stack" | "cpu" | "memory" | "name";
const SORT_MODES: SortMode[] = ["stack", "cpu", "memory", "name"];
const SORT_KEY = "panel.server.sort";
const sortListeners = new Set<() => void>();
/** The choice when storage is blocked: kept for this visit. */
let sortFallback: SortMode | null = null;

/** The chosen order, remembered in this browser. */
function useSortMode(): [SortMode, (mode: SortMode) => void] {
  const mode = useSyncExternalStore(
    (listener) => {
      sortListeners.add(listener);
      return () => sortListeners.delete(listener);
    },
    () => {
      if (sortFallback) return sortFallback;
      try {
        const stored = localStorage.getItem(SORT_KEY);
        return SORT_MODES.includes(stored as SortMode) ? (stored as SortMode) : "stack";
      } catch {
        return "stack";
      }
    },
    () => "stack" as SortMode,
  );
  const set = (next: SortMode) => {
    try {
      localStorage.setItem(SORT_KEY, next);
      sortFallback = null;
    } catch {
      // Private mode: the choice lasts until the page is left.
      sortFallback = next;
    }
    sortListeners.forEach((listener) => listener());
  };
  return [mode, set];
}

const REORDER_MS = 30_000;

/**
 * A heaviest-first order that holds still between the 10-second refreshes: it is taken
 * when the mode changes and refreshed every 30 seconds, but never while a dialog is open
 * (moving a row would pull its open stop/restart dialog out of the page's top layer).
 */
function useStableOrder(containers: ContainerView[], mode: SortMode) {
  const latest = useRef(containers);
  useEffect(() => {
    latest.current = containers;
  });
  const [names, setNames] = useState<string[] | null>(null);

  useEffect(() => {
    if (mode === "stack") return;
    const timer = setInterval(() => {
      if (document.querySelector("dialog[open]")) return;
      setNames(sortContainers(latest.current, mode).map((c) => c.name));
    }, REORDER_MS);
    return () => clearInterval(timer);
  }, [mode]);

  return {
    reset: (next: SortMode) => setNames(next === "stack" ? null : sortContainers(latest.current, next).map((c) => c.name)),
    apply: (list: ContainerView[]): ContainerView[] => {
      if (mode === "stack") return list;
      if (!names) return sortContainers(list, mode);
      const byName = new Map(list.map((c) => [c.name, c]));
      const ordered = names.flatMap((name) => byName.get(name) ?? []);
      // A container that appeared since joins at the end until the next reorder.
      return [...ordered, ...list.filter((c) => !names.includes(c.name))];
    },
  };
}

/** One flat list, heaviest first; stopped containers (no reading) at the end, by name. */
function sortContainers(containers: ContainerView[], mode: Exclude<SortMode, "stack">): ContainerView[] {
  const value = (c: ContainerView) => (mode === "cpu" ? c.cpuPct : mode === "memory" ? c.memUsed : null);
  return [...containers].sort((a, b) => {
    if (mode !== "name") {
      const diff = (value(b) ?? -1) - (value(a) ?? -1);
      if (diff !== 0) return diff;
    }
    return a.name.localeCompare(b.name);
  });
}

function groupByProject(containers: ContainerView[]): [string | null, ContainerView[]][] {
  const groups = new Map<string | null, ContainerView[]>();
  for (const c of containers) {
    const list = groups.get(c.project) ?? [];
    list.push(c);
    groups.set(c.project, list);
  }
  // Stacks alphabetically, loose containers last.
  return [...groups.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
}

function StackIcon({ project, containers }: { project: string | null; containers: ContainerView[] }) {
  const icon = stackIconFor(project, containers);
  return icon && <AppIconView icon={icon} size={18} />;
}

function ContainerRow({ container: c, onChanged }: { container: ContainerView; onChanged: () => Promise<void> }) {
  const t = useTranslations("server");
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <AppIconView icon={c.icon} className="text-xl" />
      <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-x-4 gap-y-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_5rem_6rem]">
        <div className="min-w-0" dir="ltr">
          <Link href={`/server/${encodeURIComponent(c.name)}`} className="block truncate text-start font-medium underline-offset-4 hover:underline">
            {c.name}
          </Link>
          <div className="truncate text-start text-xs text-muted">{c.image}</div>
          {c.updateAvailable && (
            <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-accent-ink" dir="auto">
              <ArrowUpCircle aria-hidden className="size-3.5" />
              {t("updateAvailable")}
            </div>
          )}
        </div>
        <ContainerStatus container={c} className="justify-self-end md:justify-self-start" />
        <Metric label={t("cpu")} value={formatPercent(c.cpuPct, 1)} />
        <Metric label={t("memory")} value={formatBytes(c.memUsed)} className="justify-self-end md:justify-self-auto" />
      </div>
      <ContainerActions container={c} onDone={onChanged} />
    </li>
  );
}

function Metric({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <span className={cn("text-sm whitespace-nowrap font-mono tabular-nums", className)}>
      <span className="text-muted">{label}</span> <span className="font-mono">{value}</span>
    </span>
  );
}

type Scale = { min: number; max: number; warnAt: number; dangerAt: number };

/** The four stat cards share one shape: label, value, detail and a segmented meter. */
function StatTile({ label, value, detail, meter, scale }: { label: string; value: string; detail?: string; meter?: number | null; scale?: Scale }) {
  return (
    <Card className="flex flex-col gap-1">
      <div className="text-sm font-medium text-muted">{label}</div>
      <div className="type-kpi">{value}</div>
      {detail && <div className="text-xs text-muted">{detail}</div>}
      {meter !== undefined && meter !== null && (
        <div className="mt-auto pt-2">
          <SegmentedMeter value={meter} {...scale} label={`${label} ${value}`} valueText={value} />
        </div>
      )}
    </Card>
  );
}

function Banner({ tone, children }: { tone: "danger"; children: ReactNode }) {
  return (
    <p role="alert" className={cn("rounded-lg px-4 py-3 text-sm font-medium", tone === "danger" && "bg-danger-soft text-danger")}>
      {children}
    </p>
  );
}
