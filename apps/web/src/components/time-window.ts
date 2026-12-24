// The maths of a zoomable time chart (time-chart.tsx): which part of the time axis is on
// screen, what a gesture does to it, and which points and labels to draw. No React here.

export interface Span {
  from: number;
  to: number;
}

/**
 * The part of the data being looked at: null is all of it. `end: null` means "up to the newest
 * data", so a zoomed live chart keeps moving; a number holds still at that time.
 */
export type View = { span: number; end: number | null } | null;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The window to draw. Always inside `extent`, also after the data has moved on. */
export function resolveView(view: View, extent: Span): Span {
  const full = extent.to - extent.from;
  if (!view || view.span >= full) return extent;
  const to = view.end === null ? extent.to : clamp(view.end, extent.from + view.span, extent.to);
  return { from: to - view.span, to };
}

/** Turns a wanted window into a view: not longer than the data, not shorter than `minSpan`, not outside. */
export function toView(wanted: Span, extent: Span, minSpan: number): View {
  const full = extent.to - extent.from;
  const span = Math.max(wanted.to - wanted.from, Math.min(minSpan, full));
  // Within 1% of everything, or of the newest point: snap, a finger cannot be that exact.
  if (span >= full * 0.99) return null;
  const middle = (wanted.from + wanted.to) / 2;
  const to = clamp(middle + span / 2, extent.from + span, extent.to);
  return { span, end: extent.to - to <= span * 0.01 ? null : to };
}

/** Zooms so that the time at `fraction` (0 = start, 1 = end) stays where it is. `factor` < 1 zooms in. */
export function zoomAt(window: Span, factor: number, fraction: number, extent: Span, minSpan: number): View {
  const span = window.to - window.from;
  const next = clamp(span * factor, Math.min(minSpan, extent.to - extent.from), extent.to - extent.from);
  const from = window.from + fraction * span - fraction * next;
  return toView({ from, to: from + next }, extent, minSpan);
}

export function pan(window: Span, deltaMs: number, extent: Span, minSpan: number): View {
  return toView({ from: window.from + deltaMs, to: window.to + deltaMs }, extent, minSpan);
}

/** Two fingers: their distance in pixels, and the point between them as a fraction of the plot. */
export interface Pinch {
  distance: number;
  center: number;
}

/** Zoom and pan in one: the time that was between the fingers stays between them. */
export function pinch(start: Span, a: Pinch, b: Pinch, extent: Span, minSpan: number): View {
  const span = start.to - start.from;
  const full = extent.to - extent.from;
  // Fingers nearly touching would make the ratio explode.
  const next = clamp((span * Math.max(a.distance, 24)) / Math.max(b.distance, 24), Math.min(minSpan, full), full);
  const anchor = start.from + a.center * span;
  const from = anchor - b.center * next;
  return toView({ from, to: from + next }, extent, minSpan);
}

/** Moves the window just enough to show `t` (walking the points with the keyboard). */
export function reveal(window: Span, t: number, extent: Span, minSpan: number): View {
  if (t < window.from) return pan(window, t - window.from, extent, minSpan);
  if (t > window.to) return pan(window, t - window.to, extent, minSpan);
  return toView(window, extent, minSpan);
}

/** Index of the point nearest in time; points are in time order. -1 when there are none. */
export function nearestIndex(points: readonly { t: number }[], t: number): number {
  let low = 0;
  let high = points.length - 1;
  if (high < 0) return -1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle]!.t < t) low = middle + 1;
    else high = middle;
  }
  return low > 0 && t - points[low - 1]!.t <= points[low]!.t - t ? low - 1 : low;
}

/** The points inside the window plus one on each side, so the line runs to both edges. */
export function visiblePoints<P extends { t: number }>(points: readonly P[], window: Span): P[] {
  let start = points.findIndex((p) => p.t >= window.from);
  if (start < 0) start = points.length;
  let end = points.findIndex((p) => p.t > window.to);
  if (end < 0) end = points.length;
  return points.slice(Math.max(0, start - 1), end + 1);
}

/** Unbroken runs of points. A missing value, or a hole longer than `gapMs`, breaks the line. */
export function segments<P extends { t: number; v: number | null }>(points: readonly P[], gapMs = Infinity): (P & { v: number })[][] {
  const runs: (P & { v: number })[][] = [];
  let run: (P & { v: number })[] | null = null;
  for (const point of points) {
    if (point.v === null) {
      run = null;
      continue;
    }
    if (!run || point.t - run[run.length - 1]!.t > gapMs) runs.push((run = []));
    run.push(point as P & { v: number });
  }
  return runs;
}

/** Adds newer readings to a live buffer: in time order, one per time (the new one wins), none older than `since`. */
export function mergePoints<P extends { t: number }>(buffer: readonly P[], incoming: readonly P[], since: number): P[] {
  const byTime = new Map([...buffer, ...incoming].map((p) => [p.t, p]));
  return [...byTime.values()].filter((p) => p.t >= since).sort((a, b) => a.t - b.t);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const STEPS = [5, 10, 15, 30].map((n) => n * SECOND).concat(
  [1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  [1, 2, 3, 4, 6, 8, 12].map((n) => n * HOUR),
  [1, 2, 7].map((n) => n * DAY),
);

/** Round clock times inside the window, about `count` of them; days and hours start at local midnight. */
export function timeTicks(window: Span, count: number): { step: number; ticks: number[] } {
  const wanted = (window.to - window.from) / Math.max(1, count);
  const step = STEPS.find((candidate) => candidate >= wanted) ?? STEPS[STEPS.length - 1]!;
  const offset = new Date(window.from).getTimezoneOffset() * MINUTE;
  const ticks: number[] = [];
  for (let t = Math.ceil((window.from - offset) / step) * step + offset; t <= window.to; t += step) ticks.push(t);
  return { step, ticks };
}
