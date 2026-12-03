"use client";

import { useLocale } from "next-intl";
import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { direction, isLocale } from "@/i18n/config";
import { cn } from "@/lib/cn";
import { linePath, smoothPath, type XY } from "./chart-paths";
import { useElementWidth } from "./use-element-width";

export interface ChartPoint {
  /** Epoch milliseconds. */
  t: number;
  v: number | null;
  /** Drawn, but not offered when hovering (e.g. a starting point added only to anchor the line). */
  skipHover?: boolean;
}

export type ChartTone = "accent" | "success" | "danger" | "muted";

export interface ChartSeries {
  id: string;
  label: string;
  points: ChartPoint[];
  tone?: ChartTone;
  /** Shade the area under the line. Best kept to one series. */
  area?: boolean;
}

interface LineChartProps {
  /** Names the chart for screen readers; with `points`, also names the single series. */
  label: string;
  /** One series. Use `series` instead for several. */
  points?: ChartPoint[];
  /** Several series on one axis; the first one drives hovering and the change shown in the tooltip. */
  series?: ChartSeries[];
  formatValue: (value: number) => string;
  /** Fixed top of the y axis (e.g. 100 for a percentage). Otherwise derived from the data. */
  max?: number;
  /** Bottom of the y axis: 0 unless given; "auto" fits the data, below zero when it goes there. */
  min?: number | "auto";
  /**
   * How points are joined: straight lines (default), steps that hold each value,
   * or a smooth curve that never overshoots the data. "smooth" also softens the
   * look: a fading fill under the line and lighter grid lines.
   */
  curve?: "linear" | "step" | "smooth";
  /** The points are whole days: label dates without times. */
  daily?: boolean;
  /** The tooltip also shows the change from the previous point of the first series. */
  showChange?: boolean;
  /** Formats that change with its sign. Defaults to a "+" before `formatValue`. */
  formatChange?: (change: number) => string;
  /** Room for the y-axis labels; money needs more than percentages. Defaults to fit `min`. */
  axisWidth?: number;
  /** What a screen reader hears; defaults to the label and the first series' latest value. */
  ariaLabel?: string;
  height?: number;
  /** Called with a point's time when it is clicked or tapped. */
  onSelect?: (t: number) => void;
  /** Time of the selected point, marked with a vertical line. */
  selected?: number | null;
}

const MARGIN = { top: 8, right: 8, bottom: 22, left: 52 };
/** Axis labels are 12px JetBrains Mono: about 7.3px a character, plus the gap to the plot. */
const CHAR_PX = 7.3;
const LABEL_GAP = 14;

/**
 * "accent" is the main series. On straight-line charts (server history) it is drawn in the text
 * colour, with orange only for the hovered point and the crosshair. Smooth charts (finances) are
 * the owner's signature look (round 2 §4): an orange line with a soft glow over an orange fade.
 */
export const TONE: Record<ChartTone, { stroke: string; fill: string; dot: string; text: string }> = {
  accent: { stroke: "stroke-text", fill: "fill-text", dot: "bg-text", text: "text-text" },
  success: { stroke: "stroke-success", fill: "fill-success", dot: "bg-success", text: "text-success" },
  danger: { stroke: "stroke-danger", fill: "fill-danger", dot: "bg-danger", text: "text-danger" },
  muted: { stroke: "stroke-muted", fill: "fill-muted", dot: "bg-muted", text: "text-muted" },
};

const SMOOTH_ACCENT = { stroke: "stroke-accent", fill: "fill-accent", dot: "bg-accent", text: "text-accent" };

/** Rounds up to 1, 2 or 5 times a power of ten, so axis labels are round numbers. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
}

/** A round step that splits the range into about three parts. */
function niceStep(range: number): number {
  const power = 10 ** Math.floor(Math.log10(range));
  const scaled = range / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * power;
}

/** An axis that hugs the data with round ends, so small changes stay visible. */
export function fitAxis(low: number, high: number): { min: number; max: number; ticks: number[] } {
  if (high === low) {
    const pad = Math.abs(high) * 0.05 || 1;
    low -= pad;
    high += pad;
  }
  const step = niceStep((high - low) / 3);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let tick = min; tick <= max + step / 2; tick += step) ticks.push(Math.round(tick * 1e6) / 1e6);
  return { min, max, ticks };
}

/**
 * Time chart with one or more series on one axis. Time always runs left to
 * right, also in Hebrew. Hovering shows a crosshair with the values at that time.
 */
export function LineChart({
  label,
  points,
  series,
  formatValue,
  max,
  min = 0,
  curve = "linear",
  daily = false,
  showChange = false,
  formatChange = (change) => `${change > 0 ? "+" : ""}${formatValue(change)}`,
  axisWidth,
  ariaLabel,
  height = 170,
  onSelect,
  selected = null,
}: LineChartProps) {
  const locale = useLocale();
  // The plot runs left to right in every language; the tooltip's text follows the page.
  const textDirection = isLocale(locale) ? direction(locale) : "ltr";
  const [wrapper, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  // Gradient ids must be unique on the page, which can hold several charts.
  const gradientId = useId().replace(/:/g, "");
  const smooth = curve === "smooth";
  const tone = (line: ChartSeries) => (smooth && (line.tone ?? "accent") === "accent" ? SMOOTH_ACCENT : TONE[line.tone ?? "accent"]);

  const lines = useMemo<ChartSeries[]>(() => series ?? [{ id: "main", label, points: points ?? [], tone: "accent", area: true }], [series, points, label]);

  const model = useMemo(() => {
    const drawable = lines[0]?.points.filter((p): p is ChartPoint & { v: number } => p.v !== null) ?? [];
    // Hovering and the tooltip's change use the first series' real points only.
    const primary = drawable.filter((p) => !p.skipHover);
    const values = lines.flatMap((line) => line.points.flatMap((p) => (p.v === null ? [] : [p.v])));
    const times = lines.flatMap((line) => line.points.map((p) => p.t));
    if (drawable.length < 2 || width <= 0) return null;
    const t0 = Math.min(...times);
    const t1 = Math.max(...times);

    let yMin: number;
    let yMax: number;
    let yTicks: number[];
    if (min === "auto") {
      const axis = fitAxis(Math.min(...values), max ?? Math.max(...values));
      ({ min: yMin, max: yMax, ticks: yTicks } = axis);
    } else {
      yMin = min;
      yMax = max ?? niceMax(Math.max(...values));
      yTicks = [yMin, (yMin + yMax) / 2, yMax];
    }

    // Room for the widest y label (money needs more than percentages); `axisWidth` is a floor.
    const widest = Math.max(...yTicks.map((tick) => formatValue(tick).length));
    const left = Math.max(axisWidth ?? MARGIN.left, Math.ceil(widest * CHAR_PX) + LABEL_GAP);
    const plotW = width - left - MARGIN.right;
    const plotH = height - MARGIN.top - MARGIN.bottom;
    const baseline = MARGIN.top + plotH;
    const x = (t: number) => left + ((t - t0) / (t1 - t0 || 1)) * plotW;
    const y = (v: number) => baseline - ((Math.min(Math.max(v, yMin), yMax) - yMin) / (yMax - yMin || 1)) * plotH;

    // Shade toward zero (or the axis end nearest to it), not always down to the bottom.
    const floor = y(0).toFixed(1);
    const draw = (segment: XY[]) => (smooth ? smoothPath(segment) : linePath(segment, curve === "step"));
    const paths = lines.map((line) => {
      // A missing value breaks the line instead of drawing through the gap.
      const segments: XY[][] = [[]];
      for (const p of line.points) {
        if (p.v === null) segments.push([]);
        else segments[segments.length - 1]!.push({ x: x(p.t), y: y(p.v) });
      }
      const drawn = segments.filter((segment) => segment.length > 0);
      const d = drawn.map(draw).join("");
      const area = drawn
        .map((segment) => `${draw(segment)}L${segment[segment.length - 1]!.x.toFixed(1)},${floor}L${segment[0]!.x.toFixed(1)},${floor}Z`)
        .join("");
      return { line, d, area };
    });

    const spanMs = t1 - t0;
    const timeFormat = new Intl.DateTimeFormat(
      locale,
      daily && spanMs > 300 * 86_400_000
        ? { month: "short", year: "2-digit" }
        : daily || spanMs > 36 * 3600 * 1000
          ? { day: "numeric", month: "numeric" }
          : { hour: "2-digit", minute: "2-digit" },
    );
    const tooltipFormat = new Intl.DateTimeFormat(
      locale,
      daily ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" },
    );
    // A short span (the 1st of the month) would repeat one date four times: keep each label once.
    const xTicks = [0, 1 / 3, 2 / 3, 1]
      .map((f) => t0 + f * spanMs)
      .filter((tick, index, all) => index === 0 || timeFormat.format(tick) !== timeFormat.format(all[index - 1]!));
    const valueAt = lines.map((line) => new Map(line.points.map((p) => [p.t, p.v])));
    const zero = yMin < 0 && yMax > 0 ? y(0) : null;
    // Overlapping fills get lighter so neither muddies the other.
    const areaCount = lines.filter((line) => line.area).length;
    return { left, areaCount, primary, x, y, paths, baseline, xTicks, yTicks, timeFormat, tooltipFormat, valueAt, zero };
  }, [lines, width, height, max, min, curve, smooth, daily, axisWidth, locale, formatValue]);

  const nearestTo = (event: MouseEvent<SVGSVGElement>): number | null => {
    if (!model || model.primary.length === 0) return null;
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    let best = Infinity;
    model.primary.forEach((p, index) => {
      const distance = Math.abs(model.x(p.t) - px);
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    });
    return nearest;
  };
  const onPointerMove = (event: MouseEvent<SVGSVGElement>) => setHover(nearestTo(event));
  // A click: the primary button pressed and released on the chart. A touch scroll or a
  // drag that ends here is not one.
  const onClick = (event: MouseEvent<SVGSVGElement>) => {
    const index = nearestTo(event);
    if (onSelect && model && index !== null) onSelect(model.primary[index]!.t);
  };
  // Arrows walk the points, Enter or Space picks one.
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (!onSelect || !model || model.primary.length === 0) return;
    const last = model.primary.length - 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      setHover((current) => Math.min(last, Math.max(0, (current ?? last) + step)));
    } else if ((event.key === "Enter" || event.key === " ") && hover !== null) {
      event.preventDefault();
      onSelect(model.primary[hover]!.t);
    }
  };
  const first = model?.primary[0]?.t;
  const lastT = model?.primary[model.primary.length - 1]?.t;
  const showSelected = selected !== null && first !== undefined && lastT !== undefined && selected >= first && selected <= lastT;

  const active = model && hover !== null ? model.primary[hover] : undefined;
  const previous = model && hover !== null && hover > 0 ? model.primary[hover - 1] : undefined;
  const latest = model?.primary[model.primary.length - 1];
  const change = active && previous ? active.v - previous.v : null;

  return (
    <div ref={wrapper} className="relative w-full min-w-0" dir="ltr" style={{ height }}>
      {/* The drawing sits on top of the box, not inside its flow: a width measured in landscape
          must never hold the box (and the page) that wide after the phone turns back. */}
      {model && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel ?? (latest ? `${label}: ${formatValue(latest.v)}` : label)}
          className={cn("absolute inset-0 touch-pan-y", onSelect && "cursor-pointer")}
          onPointerMove={onPointerMove}
          onClick={onSelect ? onClick : undefined}
          onKeyDown={onSelect ? onKeyDown : undefined}
          tabIndex={onSelect ? 0 : undefined}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
        >
          {showSelected && selected !== null && <line x1={model.x(selected)} x2={model.x(selected)} y1={MARGIN.top} y2={height - MARGIN.bottom} className="stroke-accent" strokeWidth={1.5} strokeDasharray="3 3" />}
          {model.yTicks.map((tick) => (
            <g key={tick}>
              <line
                x1={model.left}
                x2={width - MARGIN.right}
                y1={model.y(tick)}
                y2={model.y(tick)}
                className="stroke-border"
                strokeOpacity={smooth ? 0.6 : 1}
                strokeWidth={1}
                strokeDasharray={smooth ? "2 4" : undefined}
              />
              <text x={model.left - 8} y={model.y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-muted font-mono text-xs">
                {formatValue(tick)}
              </text>
            </g>
          ))}
          {model.zero !== null && <line x1={model.left} x2={width - MARGIN.right} y1={model.zero} y2={model.zero} className="stroke-muted" strokeWidth={1.25} />}
          {model.xTicks.map((tick, index) => (
            <text
              key={tick}
              x={model.x(tick)}
              y={height - 5}
              textAnchor={index === 0 ? "start" : index === model.xTicks.length - 1 ? "end" : "middle"}
              className="fill-muted font-mono text-xs"
            >
              {model.timeFormat.format(tick)}
            </text>
          ))}
          {smooth && (
            <defs>
              {model.paths.map(({ line }) =>
                line.area ? (
                  <linearGradient key={line.id} id={`${gradientId}-${line.id}`} x1="0" y1="0" x2="0" y2="1" className={tone(line).text}>
                    <stop offset="0%" stopColor="currentColor" stopOpacity={model.areaCount > 1 ? 0.14 : 0.28} />
                    <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
                  </linearGradient>
                ) : null,
              )}
            </defs>
          )}
          {model.paths.map(
            ({ line, area }) =>
              line.area &&
              (smooth ? (
                <path key={`${line.id}-area`} d={area} fill={`url(#${gradientId}-${line.id})`} />
              ) : (
                <path key={`${line.id}-area`} d={area} className={cn(tone(line).fill, "opacity-[0.08]")} />
              )),
          )}
          {model.paths.map(({ line, d }, index) => (
            <path
              key={line.id}
              d={d}
              fill="none"
              // Smooth charts: each line glows softly in its own colour.
              className={cn(tone(line).stroke, smooth && cn(tone(line).text, "chart-glow"))}
              strokeWidth={index === 0 ? (smooth ? 2.5 : 2) : 1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {active && (
            <g pointerEvents="none">
              <line x1={model.x(active.t)} x2={model.x(active.t)} y1={MARGIN.top} y2={model.baseline} className="stroke-accent" strokeWidth={1} strokeDasharray="3 3" />
              {smooth && <circle cx={model.x(active.t)} cy={model.y(active.v)} r={9} className="fill-accent" fillOpacity={0.2} />}
              <circle cx={model.x(active.t)} cy={model.y(active.v)} r={4.5} className={cn("fill-accent stroke-surface", smooth && "chart-glow text-accent")} strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {model && active && (
        <div
          dir={textDirection}
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs whitespace-nowrap shadow-md"
          // Physical on purpose: the chart's time axis is left-to-right in every language (the wrapper
          // is dir="ltr") and this is an x pixel in that axis; a logical inset would flip with the
          // tooltip's own text direction.
          // eslint-disable-next-line local/logical-css
          style={model.x(active.t) > width / 2 ? { right: width - model.x(active.t) + 10 } : { left: model.x(active.t) + 10 }}
        >
          {lines.length === 1 ? (
            <div className="font-mono font-semibold tabular-nums">{formatValue(active.v)}</div>
          ) : (
            lines.map((line, index) => {
              const value = model.valueAt[index]?.get(active.t);
              if (value === null || value === undefined) return null;
              return (
                <div key={line.id} className={cn("flex items-center gap-1.5", index === 0 && "font-semibold")}>
                  <span className={cn("size-2 rounded-full", tone(line).dot)} />
                  <span className="text-muted">{line.label}</span>
                  <span className="ms-auto ps-3 font-mono tabular-nums">{formatValue(value)}</span>
                </div>
              );
            })
          )}
          {showChange && change !== null && change !== 0 && (
            <div className={cn("font-mono font-medium tabular-nums", change > 0 ? "text-success" : "text-danger")}>
              <span aria-hidden>{change > 0 ? "▲" : "▼"}</span> <bdi>{formatChange(change)}</bdi>
            </div>
          )}
          <div className="text-muted">{model.tooltipFormat.format(active.t)}</div>
        </div>
      )}
    </div>
  );
}
