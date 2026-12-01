"use client";

import { useLocale } from "next-intl";
import { useMemo, useState, type PointerEvent, type ReactNode } from "react";
import { direction, isLocale } from "@/i18n/config";
import { cn } from "@/lib/cn";
import { roundedBarPath } from "./chart-paths";
import { niceMax, TONE, type ChartTone } from "./line-chart";
import { useElementWidth } from "./use-element-width";

export interface BarSeries {
  id: string;
  label: string;
  tone: ChartTone;
}

export interface BarGroup {
  key: string;
  /** Under the bars, e.g. "נוב׳". */
  label: string;
  /** At the top of the tooltip, e.g. "נובמבר 2026". */
  title: string;
  /** One value per series, in the same order. */
  values: number[];
}

interface BarChartProps {
  /** Names the chart for screen readers. */
  label: string;
  series: BarSeries[];
  groups: BarGroup[];
  /** Values in the tooltip. */
  formatValue: (value: number) => string;
  /** Labels on the y axis; defaults to `formatValue`. */
  formatAxis?: (value: number) => string;
  /** An extra line at the bottom of the tooltip, such as the difference. */
  footer?: (group: BarGroup) => ReactNode;
  /** Heading of the groups' column in the table screen readers get, e.g. "חודש". */
  groupHeading: string;
  height?: number;
}

const MARGIN = { top: 8, right: 8, bottom: 22, left: 64 };
const GAP = 4;
const MAX_BAR = 26;

/**
 * Side-by-side bars per group (one bar per series) with soft rounded tops.
 * Groups run left to right, also in Hebrew, like the time charts.
 */
export function BarChart({ label, series, groups, formatValue, formatAxis = formatValue, footer, groupHeading, height = 200 }: BarChartProps) {
  const locale = useLocale();
  const textDirection = isLocale(locale) ? direction(locale) : "ltr";
  const [wrapper, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const model = useMemo(() => {
    if (groups.length === 0 || width <= 0) return null;
    const top = niceMax(Math.max(0, ...groups.flatMap((g) => g.values)));
    const plotW = width - MARGIN.left - MARGIN.right;
    const plotH = height - MARGIN.top - MARGIN.bottom;
    const base = MARGIN.top + plotH;
    const y = (v: number) => base - (Math.max(0, Math.min(v, top)) / top) * plotH;
    const groupW = plotW / groups.length;
    const barW = Math.max(4, Math.min(MAX_BAR, (groupW * 0.62 - GAP * (series.length - 1)) / series.length));
    const clusterW = barW * series.length + GAP * (series.length - 1);
    const center = (index: number) => MARGIN.left + groupW * (index + 0.5);
    const bars = groups.flatMap((group, gi) =>
      group.values.map((value, si) => ({
        key: `${group.key}-${series[si]?.id ?? si}`,
        tone: series[si]?.tone ?? "accent",
        d: roundedBarPath(center(gi) - clusterW / 2 + si * (barW + GAP), barW, base, y(value)),
      })),
    );
    // Crowded labels (a year on a phone) show every other month.
    const labelEvery = groupW < 34 ? 2 : 1;
    const middle = MARGIN.left + plotW / 2;
    return { top, base, y, groupW, clusterW, center, middle, bars, labelEvery };
  }, [groups, series, width, height]);

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!model) return;
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const index = Math.floor((px - MARGIN.left) / model.groupW);
    setHover(index >= 0 && index < groups.length ? index : null);
  };

  const active = model && hover !== null ? groups[hover] : undefined;
  const activeX = model && hover !== null ? model.center(hover) : 0;
  // Beside the bars themselves (not the whole group, which can be the whole chart),
  // on the side of the chart's middle that has more room.
  const gap = model ? model.clusterW / 2 + 8 : 0;
  const tooltipStyle = model && activeX > model.middle ? { right: Math.max(0, width - activeX + gap) } : { left: Math.max(0, activeX + gap) };

  return (
    <div ref={wrapper} className="relative w-full min-w-0" dir="ltr" style={{ height }}>
      {/* The drawing sits on top of the box, not inside its flow: a width measured in landscape
          must never hold the box (and the page) that wide after the phone turns back. */}
      {model && (
        <svg width={width} height={height} aria-hidden className="absolute inset-0 touch-pan-y" onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)}>
          {[0, model.top / 2, model.top].map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={model.y(tick)} y2={model.y(tick)} className="stroke-border" strokeWidth={1} strokeDasharray={tick === 0 ? undefined : "2 4"} />
              <text x={MARGIN.left - 8} y={model.y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[11px]">
                {formatAxis(tick)}
              </text>
            </g>
          ))}
          {hover !== null && (
            <rect x={model.center(hover) - model.groupW / 2 + 2} y={MARGIN.top} width={model.groupW - 4} height={model.base - MARGIN.top} rx={8} className="fill-border" opacity={0.35} />
          )}
          {model.bars.map((bar) => bar.d && <path key={bar.key} d={bar.d} className={TONE[bar.tone].fill} />)}
          {groups.map((group, index) =>
            index % model.labelEvery === (groups.length - 1) % model.labelEvery ? (
              <text key={group.key} x={model.center(index)} y={height - 5} textAnchor="middle" className="fill-muted text-[11px]">
                {group.label}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {model && active && (
        <div
          dir={textDirection}
          className="pointer-events-none absolute top-0 z-10 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md"
          style={tooltipStyle}
        >
          <div className="mb-0.5 font-semibold">{active.title}</div>
          {series.map((s, index) => (
            <div key={s.id} className="flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", TONE[s.tone].dot)} />
              <span className="text-muted">{s.label}</span>
              <span className="ms-auto ps-3">{formatValue(active.values[index] ?? 0)}</span>
            </div>
          ))}
          {footer?.(active)}
        </div>
      )}
      {/* The bars' values for screen readers, which cannot hover. */}
      <table className="sr-only" dir={textDirection}>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{groupHeading}</th>
            {series.map((s) => (
              <th key={s.id} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.key}>
              <th scope="row">{group.title}</th>
              {series.map((s, index) => (
                <td key={s.id}>{formatValue(group.values[index] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
