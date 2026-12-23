"use client";

import type { NetWorthPoint } from "@panel/core/finance";
import { useTranslations } from "next-intl";
import { LineChart, type ChartSeries } from "@/components/line-chart";
import { Button, Card } from "@/components/ui";
import { useRemembered, useRememberedFlag } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { Money, useMoney } from "@/lib/money";
import { evenlySpaced } from "./sampling";
import { useNetWorth } from "./use-finance";

type Range = "1m" | "3m" | "1y" | "all";
const RANGES: Range[] = ["1m", "3m", "1y", "all"];
const RANGE_DAYS: Record<Exclude<Range, "all">, number> = { "1m": 30, "3m": 91, "1y": 365 };

/** Noon UTC keeps the day the same in every time zone the chart may be shown in. */
const toTime = (day: string) => Date.parse(`${day}T12:00:00Z`);

type Field = "net" | "assets" | "liabilities";
const line = (points: NetWorthPoint[], field: Field) => points.map((p) => ({ t: toTime(p.day), v: p[field] }));

/** Net worth today, its change over the last 30 days, and its history as one chart. */
export function NetWorthCard({ version, instanceId }: { version: string; instanceId: string | null }) {
  const t = useTranslations("finance.netWorth");
  const money = useMoney();
  const wholeMoney = useMoney("whole");
  const signedWholeMoney = useMoney("whole", { signed: true });
  const { points, failed, retry } = useNetWorth(version, instanceId);
  const [range, setRange] = useRemembered<Range | "auto">("finance.networth.range", "auto", ["auto", ...RANGES]);
  const [assets, setAssets] = useRememberedFlag("finance.networth.assets", false);
  const [liabilities, setLiabilities] = useRememberedFlag("finance.networth.liabilities", false);
  const extra = { assets, liabilities };

  if (points === null && failed) {
    return (
      <Card className="flex flex-wrap items-center gap-3">
        <p className="me-auto text-sm">{t("failed")}</p>
        <Button variant="outline" onClick={retry}>
          {t("retry")}
        </Button>
      </Card>
    );
  }
  if (points === null) return <Card className="h-40 animate-pulse" aria-busy />;
  if (points.length === 0) {
    return (
      <Card className="flex flex-col gap-1">
        <h2 className="text-sm font-medium text-muted">{t("title")}</h2>
        <p className="text-sm">{t("empty")}</p>
      </Card>
    );
  }

  // One point per day, so the number of points tells how much history there is.
  const spanDays = points.length - 1;
  const available = (value: Range) => value === "all" || spanDays >= RANGE_DAYS[value];
  const active: Range = range !== "auto" && available(range) ? range : available("3m") ? "3m" : "all";
  const visible = active === "all" ? points : points.slice(-(RANGE_DAYS[active] + 1));
  const latest = points[points.length - 1]!;
  const monthAgo = points.length > 30 ? points[points.length - 31]! : null;
  const change = monthAgo ? latest.net - monthAgo.net : null;
  // With nothing owed, assets and net worth are the same line: no point offering them.
  const hasLiabilities = visible.some((p) => p.liabilities > 0);

  // A point every few days lets the curve bend softly instead of jumping within a few pixels.
  const drawn = evenlySpaced(visible);
  const series: ChartSeries[] = [{ id: "net", label: t("net"), tone: "accent", area: true, points: line(drawn, "net") }];
  if (hasLiabilities && extra.assets) series.push({ id: "assets", label: t("assets"), tone: "muted", points: line(drawn, "assets") });
  if (hasLiabilities && extra.liabilities) series.push({ id: "liabilities", label: t("liabilities"), tone: "danger", points: line(drawn, "liabilities") });

  return (
    <Card className="glow flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
        <div className="me-auto flex flex-col gap-0.5">
          <h2 className="text-sm font-medium text-muted">{t("title")}</h2>
          <div className="text-3xl font-bold">
            <Money value={money(latest.net)} />
          </div>
          {change !== null && (
            <div className={cn("text-sm font-medium", change >= 0 ? "text-success" : "text-danger")}>
              <span aria-hidden>{change >= 0 ? "▲" : "▼"}</span> <Money value={signedWholeMoney(change)} /> {t("last30")}
            </div>
          )}
        </div>
        <dl className="flex gap-8 text-sm">
          <div>
            <dt className="text-muted">{t("assets")}</dt>
            <dd className="font-semibold">
              <Money value={money(latest.assets)} />
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t("liabilities")}</dt>
            <dd className={cn("font-semibold", latest.liabilities > 0 && "text-danger")}>
              <Money value={money(latest.liabilities)} />
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {hasLiabilities &&
          (["assets", "liabilities"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={extra[key]}
              onClick={() => (key === "assets" ? setAssets : setLiabilities)(!extra[key])}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition",
                extra[key] ? "border-transparent bg-accent-soft text-text" : "border-border text-muted hover:text-text",
              )}
            >
              <span className={cn("size-2 rounded-full", key === "assets" ? "bg-muted" : "bg-danger")} />
              {t(key)}
            </button>
          ))}
        <div className="ms-auto flex rounded-full border border-border p-0.5" role="group" aria-label={t("range")}>
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              disabled={!available(value)}
              aria-pressed={active === value}
              onClick={() => setRange(value)}
              className={cn(
                "cursor-pointer glow rounded-full px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40",
                active === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted enabled:hover:text-text",
              )}
            >
              {t(`ranges.${value}`)}
            </button>
          ))}
        </div>
      </div>

      {visible.length >= 2 ? (
        <LineChart
          label={t("title")}
          series={series}
          formatValue={(value) => wholeMoney(value)}
          formatChange={(value) => signedWholeMoney(value)}
          min="auto"
          // The owner's choice (round 2): a smooth curve that never overshoots the data.
          curve="smooth"
          daily
          showChange
          height={240}
        />
      ) : (
        <p className="text-sm text-muted">{t("notEnough")}</p>
      )}
      <p className="text-xs text-muted">{t("note")}</p>
    </Card>
  );
}
