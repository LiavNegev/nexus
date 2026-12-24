"use client";

import { useLocale } from "next-intl";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { direction, isLocale } from "@/i18n/config";
import { cn } from "@/lib/cn";
import { linePath } from "./chart-paths";
import { niceMax } from "./line-chart";
import { DAY, nearestIndex, pan, pinch, resolveView, reveal, segments, timeTicks, visiblePoints, zoomAt, type Pinch, type Span, type View } from "./time-window";
import { useElementWidth } from "./use-element-width";

interface TimeChartProps {
  label: string;
  points: { t: number; v: number | null }[];
  /** The whole time axis; `view` is the part of it on screen, shared by the charts of one page. */
  extent: Span;
  view: View;
  onView: (view: View) => void;
  /** The closest zoom, in ms. */
  minSpan: number;
  formatValue: (value: number) => string;
  /** Fixed top of the y axis; otherwise derived from the data. */
  max?: number;
  height?: number;
  /** Live charts: the time at the right edge right now. The line glides towards it between renders. */
  edgeNow?: () => number;
  /** Stands still although it is live, because someone is reading one of the charts. */
  held?: boolean;
  /** Someone is reading or moving the chart (true), or let go of it (false). */
  onHold?: (held: boolean) => void;
  /** A hole longer than this breaks the line. */
  gapMs?: number;
  /** Called with a point's time when it is clicked or tapped, never after a drag. */
  onSelect?: (t: number) => void;
  selected?: number | null;
}

const MARGIN = { top: 8, right: 8, bottom: 22, left: 64 };
/** Movement that turns a press into a drag, and the wait that turns it into a reading without one. */
const SLOP_PX = 8;
const LONG_PRESS_MS = 250;
const DOUBLE_TAP_MS = 300;

/**
 * idle; press: a finger is down, not yet clear what it wants; scrub: reads values; pan: a mouse
 * drags a zoomed chart; pinch: two fingers; ignored: the page scrolls, or a pinch lost a finger.
 */
type Mode = "idle" | "press" | "scrub" | "pan" | "pinch" | "ignored";

/**
 * A single-series time chart that can be read and zoomed by touch, mouse and keyboard:
 *   one finger   up/down scrolls the page; sideways (or a long press) reads values
 *   two fingers  pinch zooms time, moving together pans; double tap shows everything again
 *   mouse        hover reads, ctrl/⌘ + wheel zooms, drag or sideways wheel pans when zoomed
 *   keyboard     arrows read, + and - zoom, 0 or Escape shows everything, Enter selects
 * Time runs left to right in every language.
 */
export function TimeChart({ label, points, extent, view, onView, minSpan, formatValue, max, height = 170, edgeNow, held = false, onHold, gapMs, onSelect, selected = null }: TimeChartProps) {
  const locale = useLocale();
  const textDirection = isLocale(locale) ? direction(locale) : "ltr";
  const [wrapper, width] = useElementWidth<HTMLDivElement>();
  const clipId = useId().replace(/:/g, "");
  /** Time of the point being read. */
  const [cursor, setCursor] = useState<number | null>(null);

  const { from, to } = resolveView(view, extent);
  const plotW = width - MARGIN.left - MARGIN.right;
  const baseline = height - MARGIN.bottom;
  const pxPerMs = plotW / (to - from || 1);
  const readable = useMemo(() => points.filter((p): p is { t: number; v: number } => p.v !== null), [points]);

  const model = useMemo(() => {
    if (plotW <= 0) return null;
    // The scale comes from all points, not the visible ones, so it holds still while panning.
    const yMax = max ?? niceMax(readable.reduce((top, p) => Math.max(top, p.v), 0));
    const x = (t: number) => MARGIN.left + (t - from) * pxPerMs;
    const y = (v: number) => baseline - (Math.min(Math.max(v, 0), yMax) / yMax) * (baseline - MARGIN.top);
    const runs = segments(visiblePoints(points, { from, to }), gapMs).map((run) => run.map((p) => ({ x: x(p.t), y: y(p.v) })));
    const line = runs.map((run) => linePath(run)).join("");
    const area = runs.map((run) => `${linePath(run)}L${run[run.length - 1]!.x.toFixed(1)},${baseline}L${run[0]!.x.toFixed(1)},${baseline}Z`).join("");

    // A little past the edge, so a live chart's next label glides in instead of popping up.
    const { step, ticks } = timeTicks({ from, to: to + (to - from) * 0.05 }, plotW / 70);
    const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: step < 60_000 ? "2-digit" : undefined, hourCycle: "h23" });
    const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" });
    const labels = ticks.map((t) => {
      const midnight = new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0;
      return { t, text: step >= DAY || (midnight && to - from > DAY / 2) ? date.format(t) : clock.format(t) };
    });
    return { x, y, line, area, labels, yTicks: [0, yMax / 2, yMax] };
  }, [points, readable, from, to, pxPerMs, plotW, baseline, max, gapMs, locale]);

  const readout = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", second: edgeNow ? "2-digit" : undefined, hourCycle: "h23" }),
    [locale, edgeNow],
  );

  // Between renders a live chart only shifts sideways, straight in the DOM: no React work per frame.
  const moving = useRef<(SVGGElement | null)[]>([]);
  const glides = edgeNow !== undefined && !held && to === extent.to;
  useLayoutEffect(() => {
    const place = (dx: number) => moving.current.forEach((group) => group?.setAttribute("transform", `translate(${dx.toFixed(2)} 0)`));
    if (!glides || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return place(0);
    let frame = 0;
    const step = () => {
      place(-Math.max(0, edgeNow() - to) * pxPerMs);
      frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [glides, edgeNow, to, pxPerMs, model]);

  const gesture = useRef({
    mode: "idle" as Mode,
    fingers: new Map<number, { x: number; y: number }>(),
    start: { x: 0, y: 0, window: extent, pinch: { distance: 0, center: 0 } as Pinch },
    /** The press became a drag, so the click that may follow is not one. */
    dragged: false,
    longPress: 0,
    tap: { at: 0, timer: 0 },
  });

  const hold = (held: boolean) => onHold?.(held);
  const fraction = (clientX: number) => (clientX - wrapper.current!.getBoundingClientRect().left - MARGIN.left) / plotW;
  const pointAt = (clientX: number): number | null => {
    const index = nearestIndex(readable, from + Math.min(Math.max(fraction(clientX), 0), 1) * (to - from));
    // Zoomed into a hole, the nearest point can be off screen.
    const t = readable[index]?.t;
    return t !== undefined && t >= from && t <= to ? t : null;
  };
  const scrub = (clientX: number) => {
    gesture.current.mode = "scrub";
    gesture.current.dragged = true;
    hold(true);
    setCursor(pointAt(clientX));
  };
  const pinchNow = (): Pinch => {
    const [a, b] = [...gesture.current.fingers.values()];
    return { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), center: fraction((a!.x + b!.x) / 2) };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    const { clientX: x, clientY: y } = event;
    if (event.pointerType === "mouse") {
      if (event.button !== 0) return;
      g.mode = "press";
      g.dragged = false;
      g.start = { ...g.start, x, y, window: { from, to } };
      return;
    }
    // The line under the finger is redrawn all the time; the chart itself stays.
    event.currentTarget.setPointerCapture(event.pointerId);
    g.fingers.set(event.pointerId, { x, y });
    window.clearTimeout(g.longPress);
    if (g.fingers.size === 1) {
      g.mode = "press";
      g.dragged = false;
      g.start = { ...g.start, x, y };
      g.longPress = window.setTimeout(() => {
        if (g.mode === "press") scrub(x);
      }, LONG_PRESS_MS);
    } else if (g.fingers.size === 2) {
      g.mode = "pinch";
      g.dragged = true;
      g.start = { ...g.start, window: { from, to }, pinch: pinchNow() };
      setCursor(null);
      hold(true);
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    const { clientX: x, clientY: y } = event;
    const dx = x - g.start.x;
    if (event.pointerType === "mouse") {
      if (g.mode === "press" && view && Math.abs(dx) > SLOP_PX / 2) {
        event.currentTarget.setPointerCapture(event.pointerId);
        g.mode = "pan";
        g.dragged = true;
        setCursor(null);
      }
      hold(true);
      if (g.mode === "pan") onView(pan(g.start.window, -dx / pxPerMs, extent, minSpan));
      else setCursor(pointAt(x));
      return;
    }
    if (!g.fingers.has(event.pointerId)) return;
    g.fingers.set(event.pointerId, { x, y });
    if (g.mode === "press") {
      const dy = y - g.start.y;
      if (Math.hypot(dx, dy) < SLOP_PX) return;
      window.clearTimeout(g.longPress);
      if (Math.abs(dx) >= Math.abs(dy)) scrub(x);
      else g.mode = "ignored";
    } else if (g.mode === "scrub") setCursor(pointAt(x));
    else if (g.mode === "pinch") onView(pinch(g.start.window, g.start.pinch, pinchNow(), extent, minSpan));
  };

  const onPointerEnd = (event: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (event.pointerType === "mouse") {
      g.mode = "idle";
      return;
    }
    window.clearTimeout(g.longPress);
    g.fingers.delete(event.pointerId);
    if (g.fingers.size > 0) {
      // The finger left over from a pinch must not start reading values.
      g.mode = "ignored";
      return;
    }
    g.mode = "idle";
    setCursor(null);
    hold(false);
  };

  const onPointerLeave = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== "mouse" || gesture.current.mode === "pan") return;
    setCursor(null);
    hold(false);
  };

  // A tap or click. When zoomed it waits a moment: a second one means "show everything again".
  const onClick = (event: MouseEvent<SVGSVGElement>) => {
    const { dragged, tap } = gesture.current;
    if (dragged) return;
    const t = pointAt(event.clientX);
    const select = () => t !== null && onSelect?.(t);
    if (!view) return void select();
    window.clearTimeout(tap.timer);
    if (event.timeStamp - tap.at < DOUBLE_TAP_MS) {
      tap.at = 0;
      onView(null);
      return;
    }
    tap.at = event.timeStamp;
    tap.timer = window.setTimeout(select, DOUBLE_TAP_MS);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const current = cursor === null ? -1 : nearestIndex(readable, cursor);
    const read = (index: number) => {
      const point = readable[Math.min(Math.max(index, 0), readable.length - 1)];
      if (!point) return;
      hold(true);
      setCursor(point.t);
      if (view) onView(reveal({ from, to }, point.t, extent, minSpan));
    };
    const zoom = (factor: number) => onView(zoomAt({ from, to }, factor, cursor === null ? 1 : (cursor - from) / (to - from), extent, minSpan));
    const newest = nearestIndex(readable, to);
    if (event.key === "ArrowRight") read(current < 0 ? newest : current + 1);
    else if (event.key === "ArrowLeft") read(current < 0 ? newest : current - 1);
    else if (event.key === "Home") read(0);
    else if (event.key === "End") read(readable.length - 1);
    else if (event.key === "+" || event.key === "=") zoom(0.5);
    else if (event.key === "-") zoom(2);
    else if (event.key === "0") onView(null);
    else if (event.key === "Escape" && (cursor !== null || view)) {
      setCursor(null);
      hold(false);
      onView(null);
    } else if ((event.key === "Enter" || event.key === " ") && cursor !== null && onSelect) onSelect(cursor);
    else return;
    event.preventDefault();
  };

  // React listens to wheel and touchmove passively, where preventDefault does nothing.
  const onWheel = (event: globalThis.WheelEvent) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const factor = Math.exp(Math.min(Math.max(event.deltaY, -100), 100) * 0.005);
      onView(zoomAt({ from, to }, factor, Math.min(Math.max(fraction(event.clientX), 0), 1), extent, minSpan));
    } else if (view && Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      // Also keeps a sideways swipe on a trackpad from going back a page.
      event.preventDefault();
      onView(pan({ from, to }, event.deltaX / pxPerMs, extent, minSpan));
    }
  };
  const wheel = useRef(onWheel);
  useEffect(() => {
    wheel.current = onWheel;
  });
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const onWheelEvent = (event: globalThis.WheelEvent) => wheel.current(event);
    // Once a gesture belongs to the chart, the page must not scroll or zoom under it.
    const onTouchMove = (event: TouchEvent) => {
      const { mode } = gesture.current;
      if (event.cancelable && (event.touches.length > 1 || mode === "scrub" || mode === "pinch")) event.preventDefault();
    };
    element.addEventListener("wheel", onWheelEvent, { passive: false });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    const g = gesture.current;
    return () => {
      element.removeEventListener("wheel", onWheelEvent);
      element.removeEventListener("touchmove", onTouchMove);
      window.clearTimeout(g.longPress);
      window.clearTimeout(g.tap.timer);
    };
  }, [wrapper]);

  const active = cursor === null ? undefined : readable[nearestIndex(readable, cursor)];
  const spoken = active ?? readable[readable.length - 1];
  const activeX = model && active ? model.x(active.t) : 0;

  return (
    <div ref={wrapper} className="relative w-full min-w-0 select-none" dir="ltr" style={{ height }}>
      {/* On top of the box, not in its flow: see LineChart. */}
      {model && (
        <svg
          width={width}
          height={height}
          // A slider over time: screen readers speak the value and time while the arrows walk the points.
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={Math.round(from)}
          aria-valuemax={Math.round(to)}
          aria-valuenow={Math.round(Math.min(Math.max(spoken?.t ?? to, from), to))}
          aria-valuetext={spoken ? `${formatValue(spoken.v)}, ${readout.format(spoken.t)}` : undefined}
          className={cn("absolute inset-0 touch-pan-y [-webkit-touch-callout:none]", view ? "cursor-grab active:cursor-grabbing" : onSelect && "cursor-pointer")}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onPointerLeave={onPointerLeave}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (cursor === null) return;
            setCursor(null);
            hold(false);
          }}
        >
          <defs>
            <clipPath id={`${clipId}-plot`}>
              <rect x={MARGIN.left} y={0} width={plotW} height={height} />
            </clipPath>
            <clipPath id={`${clipId}-times`}>
              <rect x={MARGIN.left - 20} y={0} width={plotW + 20 + MARGIN.right} height={height} />
            </clipPath>
          </defs>
          {model.yTicks.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={model.y(tick)} y2={model.y(tick)} className="stroke-border" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={model.y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-muted font-mono text-xs">
                {formatValue(tick)}
              </text>
            </g>
          ))}
          <g clipPath={`url(#${clipId}-times)`}>
            <g ref={(group) => void (moving.current[0] = group)}>
              {model.labels.map(({ t, text }) => (
                <text key={t} x={model.x(t)} y={height - 5} textAnchor="middle" className="fill-muted font-mono text-xs">
                  {text}
                </text>
              ))}
            </g>
          </g>
          <g clipPath={`url(#${clipId}-plot)`}>
            <g ref={(group) => void (moving.current[1] = group)}>
              <path d={model.area} className="fill-accent opacity-[0.08]" />
              <path d={model.line} fill="none" className="stroke-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {selected !== null && <line x1={model.x(selected)} x2={model.x(selected)} y1={MARGIN.top} y2={baseline} className="stroke-accent" strokeWidth={1.5} strokeDasharray="3 3" />}
            </g>
          </g>
          {active && (
            <g pointerEvents="none">
              <line x1={activeX} x2={activeX} y1={MARGIN.top} y2={baseline} className="stroke-muted" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={activeX} cy={model.y(active.v)} r={4.5} className="fill-accent stroke-surface" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {model && active && (
        <div
          dir={textDirection}
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs whitespace-nowrap shadow-md"
          // Physical on purpose, as in LineChart: an x pixel on a time axis that is left-to-right in every language.
          // eslint-disable-next-line local/logical-css
          style={activeX > width / 2 ? { right: width - activeX + 10 } : { left: activeX + 10 }}
        >
          <div className="font-mono font-semibold tabular-nums">{formatValue(active.v)}</div>
          <div className="font-mono text-muted tabular-nums">
            <bdi dir="ltr">{readout.format(active.t)}</bdi>
          </div>
        </div>
      )}
    </div>
  );
}
