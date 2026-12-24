import { describe, expect, it } from "vitest";
import { mergePoints, nearestIndex, pan, pinch, resolveView, reveal, segments, timeTicks, toView, visiblePoints, zoomAt } from "./time-window";

const extent = { from: 0, to: 1000 };
const at = (...times: number[]) => times.map((t) => ({ t, v: t as number | null }));

describe("views", () => {
  it("shows everything by default and when the wanted window is as long as the data", () => {
    expect(resolveView(null, extent)).toEqual(extent);
    expect(toView({ from: -50, to: 1100 }, extent, 10)).toBeNull();
  });
  it("keeps the window inside the data and above the shortest span", () => {
    expect(resolveView(toView({ from: -100, to: 100 }, extent, 10), extent)).toEqual({ from: 0, to: 200 });
    const tiny = resolveView(toView({ from: 499, to: 501 }, extent, 100), extent);
    expect(tiny).toEqual({ from: 450, to: 550 });
  });
  it("follows the newest data only when it ends there", () => {
    const later = { from: 500, to: 1500 };
    expect(resolveView(toView({ from: 800, to: 1000 }, extent, 10), later)).toEqual({ from: 1300, to: 1500 });
    expect(resolveView(toView({ from: 600, to: 800 }, extent, 10), later)).toEqual({ from: 600, to: 800 });
    // Data that fell out of a live buffer cannot stay on screen.
    expect(resolveView(toView({ from: 100, to: 300 }, extent, 10), later)).toEqual({ from: 500, to: 700 });
  });
});

describe("gestures", () => {
  it("zooms around the pointer", () => {
    expect(resolveView(zoomAt(extent, 0.5, 0.25, extent, 10), extent)).toEqual({ from: 125, to: 625 });
    expect(zoomAt({ from: 125, to: 625 }, 4, 0.25, extent, 10)).toBeNull();
  });
  it("stops at the shortest span without drifting", () => {
    const window = { from: 400, to: 500 };
    expect(resolveView(zoomAt(window, 0.1, 0, extent, 100), extent)).toEqual(window);
  });
  it("pans and stops at the ends", () => {
    expect(resolveView(pan({ from: 400, to: 600 }, -100, extent, 10), extent)).toEqual({ from: 300, to: 500 });
    expect(resolveView(pan({ from: 400, to: 600 }, 5000, extent, 10), extent)).toEqual({ from: 800, to: 1000 });
  });
  it("keeps the time between the fingers under them, zooming and panning at once", () => {
    const next = resolveView(pinch(extent, { distance: 100, center: 0.5 }, { distance: 200, center: 0.4 }, extent, 10), extent);
    expect(next.to - next.from).toBe(500);
    expect(next.from + 0.4 * 500).toBe(500);
  });
  it("two fingers moving together only pan", () => {
    const start = { from: 400, to: 600 };
    expect(resolveView(pinch(start, { distance: 100, center: 0.5 }, { distance: 100, center: 0.75 }, extent, 10), extent)).toEqual({ from: 350, to: 550 });
  });
  it("reveals a point outside the window", () => {
    expect(resolveView(reveal({ from: 400, to: 600 }, 350, extent, 10), extent)).toEqual({ from: 350, to: 550 });
    expect(resolveView(reveal({ from: 400, to: 600 }, 500, extent, 10), extent)).toEqual({ from: 400, to: 600 });
  });
});

describe("points", () => {
  it("finds the nearest", () => {
    const points = at(0, 10, 20);
    expect([-5, 4, 6, 14, 99].map((t) => nearestIndex(points, t))).toEqual([0, 0, 1, 1, 2]);
    expect(nearestIndex([], 5)).toBe(-1);
  });
  it("keeps one neighbour on each side", () => {
    expect(visiblePoints(at(0, 10, 20, 30, 40), { from: 15, to: 25 }).map((p) => p.t)).toEqual([10, 20, 30]);
    expect(visiblePoints(at(0, 10), { from: 50, to: 60 }).map((p) => p.t)).toEqual([10]);
  });
  it("breaks the line at missing values and long holes", () => {
    const runs = segments([...at(0, 10), { t: 20, v: null }, ...at(30, 100)], 50);
    expect(runs.map((run) => run.map((p) => p.t))).toEqual([[0, 10], [30], [100]]);
  });
  it("merges a reconnect's history without doubles", () => {
    expect(mergePoints(at(0, 10, 20), at(20, 10, 30), 10).map((p) => p.t)).toEqual([10, 20, 30]);
  });
});

it("labels round clock times", () => {
  const start = new Date(2026, 11, 24, 10, 7).getTime();
  const { ticks } = timeTicks({ from: start, to: start + 3_600_000 }, 4);
  expect(ticks.map((t) => new Date(t).getMinutes())).toEqual([15, 30, 45, 0]);
  const week = timeTicks({ from: start, to: start + 7 * 86_400_000 }, 4);
  expect(week.ticks.every((t) => new Date(t).getHours() === 0)).toBe(true);
});
