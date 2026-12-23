"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { LineChart } from "@/components/line-chart";
import { Card } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { formatBytes, formatPercent } from "@/lib/format";
import type { Breakdown, HistoryRange } from "@/lib/server-data";
import { useHistory } from "./use-server-data";

const RANGES: HistoryRange[] = ["1h", "24h", "7d"];

/** CPU and memory over time, for the host or for one container. */
export function HistoryCharts({ container, cpuMax }: { container?: string; cpuMax?: number }) {
  const t = useTranslations("server");
  const [range, setRange] = useRemembered<HistoryRange>(container ? "server.container.range" : "server.range", "24h", RANGES);
  const points = useHistory(range, container);
  // Host charts only: a tapped point shows which containers used what at that moment.
  const [selected, setSelected] = useState<number | null>(null);
  const select = container ? undefined : (at: number) => setSelected((current) => (current === at ? null : at));
  const hasData = (points?.filter((p) => p.cpu !== null || p.mem !== null).length ?? 0) >= 2;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("history")}</h2>
        <div className="flex rounded-full border border-border bg-surface p-0.5" role="group" aria-label={t("history")}>
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={range === value}
              onClick={() => {
                setRange(value);
                setSelected(null);
              }}
              className={cn(
                "cursor-pointer glow rounded-full px-3 py-1 text-sm font-medium transition",
                range === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
              )}
            >
              {t(`range.${value}`)}
            </button>
          ))}
        </div>
      </div>

      {points !== null && !hasData ? (
        <Card className="text-muted">{t("noHistory")}</Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="glow">
            <h3 className="mb-3 text-sm font-medium text-muted">{t("cpu")}</h3>
            <LineChart
              label={t("cpu")}
              points={(points ?? []).map((p) => ({ t: p.t, v: p.cpu }))}
              max={cpuMax}
              formatValue={(v) => formatPercent(v, v < 10 && v > 0 ? 1 : 0)}
              onSelect={select}
              selected={selected}
            />
          </Card>
          <Card className="glow">
            <h3 className="mb-3 text-sm font-medium text-muted">{t("memory")}</h3>
            <LineChart
              label={t("memory")}
              points={(points ?? []).map((p) => ({ t: p.t, v: p.mem }))}
              formatValue={formatBytes}
              onSelect={select}
              selected={selected}
            />
          </Card>
        </div>
      )}
      {!container &&
        hasData &&
        (selected === null ? (
          <p className="mt-2 text-xs text-muted">{t("breakdown.hint")}</p>
        ) : (
          <BreakdownCard range={range} from={selected} onClose={() => setSelected(null)} />
        ))}
    </section>
  );
}

const TOP = 8;
/** Length of one chart bucket per range, as getHistory bins them. */
const BUCKET_MS: Record<HistoryRange, number> = { "1h": 30_000, "24h": 5 * 60_000, "7d": 30 * 60_000 };

/** Who used the CPU and memory in one bucket of the host charts, and how much was outside Docker. */
function BreakdownCard({ range, from, onClose }: { range: HistoryRange; from: number; onClose: () => void }) {
  const t = useTranslations("server");
  const format = useFormatter();
  const [state, setState] = useState<{ key: string; data: Breakdown | null; failed: boolean } | null>(null);
  const key = `${range}:${from}`;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/server/breakdown?range=${range}&from=${from}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as Breakdown;
        if (!cancelled) setState({ key: `${range}:${from}`, data, failed: false });
      })
      .catch(() => {
        if (!cancelled) setState({ key: `${range}:${from}`, data: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [range, from]);

  const current = state?.key === key ? state : null;
  const data = current?.data ?? null;
  const when = format.dateTimeRange(new Date(from), new Date(from + BUCKET_MS[range]), { weekday: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <Card className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{t("breakdown.title", { when })}</h3>
        <button type="button" onClick={onClose} className="cursor-pointer text-sm font-medium text-muted hover:text-text">
          {t("breakdown.close")}
        </button>
      </div>
      {!current && <p className="text-sm text-muted">{t("breakdown.loading")}</p>}
      {current?.failed && <p className="text-sm text-danger">{t("breakdown.failed")}</p>}
      {data && data.containers.length === 0 && <p className="text-sm text-muted">{t("breakdown.empty")}</p>}
      {data && data.containers.length > 0 && (
        <div className="grid gap-6 md:grid-cols-2">
          <Usage
            title={t("cpu")}
            total={data.host.cpuPct}
            items={data.containers.map((c) => ({ name: c.name, value: c.cpuPct }))}
            outside={data.outside.cpuPct}
            format={(v) => formatPercent(v, v < 10 && v > 0 ? 1 : 0)}
          />
          <Usage
            title={t("memory")}
            total={data.host.memUsed}
            items={data.containers.map((c) => ({ name: c.name, value: c.memUsed }))}
            outside={data.outside.memUsed}
            format={formatBytes}
          />
        </div>
      )}
    </Card>
  );
}

function Usage({
  title,
  total,
  items,
  outside,
  format,
}: {
  title: string;
  total: number | null;
  items: { name: string; value: number | null }[];
  outside: number | null;
  format: (value: number) => string;
}) {
  const t = useTranslations("server");
  const sorted = items.filter((item) => item.value !== null && item.value > 0).sort((a, b) => b.value! - a.value!);
  const top = sorted.slice(0, TOP);
  const rest = sorted.slice(TOP).reduce((sum, item) => sum + item.value!, 0);
  const rows = [
    ...top.map((item) => ({ key: item.name, label: item.name, value: item.value!, muted: false })),
    ...(rest > 0 ? [{ key: "rest", label: t("breakdown.rest", { count: sorted.length - TOP }), value: rest, muted: true }] : []),
    ...(outside !== null && outside > 0 ? [{ key: "outside", label: t("breakdown.outside"), value: outside, muted: true }] : []),
  ];
  const scale = Math.max(total ?? 0, ...rows.map((row) => row.value), 1e-9);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{title}</span>
        {total !== null && <span className="text-muted">{t("breakdown.total", { value: format(total) })}</span>}
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li key={row.key} className="grid grid-cols-[minmax(0,9rem)_1fr_4.5rem] items-center gap-2 text-sm">
            <span className={cn("max-w-full justify-self-start truncate", row.muted && "text-muted")} dir={row.muted ? undefined : "ltr"}>
              {row.label}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-surface-2">
              <span className={cn("block h-full rounded-full", row.muted ? "bg-border" : "bg-muted")} style={{ width: `${(row.value / scale) * 100}%` }} />
            </span>
            <span className="text-end font-mono tabular-nums text-muted">{format(row.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
