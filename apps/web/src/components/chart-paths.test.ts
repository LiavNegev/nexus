import { describe, expect, it } from "vitest";
import { linePath, roundedBarPath, smoothPath, type XY } from "./chart-paths";

/** The numbers of every "C" command: [c1x, c1y, c2x, c2y, x, y] per segment. */
function curves(d: string): number[][] {
  return [...d.matchAll(/C([^C]+)/g)].map((m) => m[1]!.split(",").map(Number));
}

describe("smoothPath", () => {
  it("handles zero, one and two points", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([{ x: 1, y: 2 }])).toBe("M1.0,2.0");
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 5 }])).toBe("M0.0,0.0L10.0,5.0");
  });

  it("passes through every point", () => {
    const points: XY[] = [{ x: 0, y: 50 }, { x: 10, y: 20 }, { x: 20, y: 80 }, { x: 30, y: 80 }];
    const segments = curves(smoothPath(points));
    expect(segments).toHaveLength(3);
    segments.forEach((segment, i) => {
      expect(segment[4]).toBeCloseTo(points[i + 1]!.x, 1);
      expect(segment[5]).toBeCloseTo(points[i + 1]!.y, 1);
    });
  });

  it("never overshoots: control points stay between the two values they join", () => {
    // A balance with sharp jumps and flat stretches, the worst case for overshoot.
    const values = [100, 100, 40, 40, 300, 290, 290, 50, 60, 60];
    const points = values.map((y, i) => ({ x: i * 7, y }));
    curves(smoothPath(points)).forEach((segment, i) => {
      const low = Math.min(values[i]!, values[i + 1]!) - 0.05;
      const high = Math.max(values[i]!, values[i + 1]!) + 0.05;
      expect(segment[1]).toBeGreaterThanOrEqual(low);
      expect(segment[1]).toBeLessThanOrEqual(high);
      expect(segment[3]).toBeGreaterThanOrEqual(low);
      expect(segment[3]).toBeLessThanOrEqual(high);
    });
  });

  it("keeps a flat stretch flat", () => {
    const segment = curves(smoothPath([{ x: 0, y: 10 }, { x: 5, y: 30 }, { x: 10, y: 30 }, { x: 15, y: 30 }]))[1]!;
    expect(segment[1]).toBeCloseTo(30, 1);
    expect(segment[3]).toBeCloseTo(30, 1);
  });
});

describe("linePath", () => {
  it("draws lines or steps", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 5 }];
    expect(linePath(points)).toBe("M0.0,0.0L10.0,5.0");
    expect(linePath(points, true)).toBe("M0.0,0.0H10.0V5.0");
  });
});

describe("roundedBarPath", () => {
  it("rounds the top corners of an upward bar", () => {
    expect(roundedBarPath(10, 20, 100, 40, 6)).toBe("M10.0,100.0V46.0Q10.0,40.0 16.0,40.0H24.0Q30.0,40.0 30.0,46.0V100.0Z");
  });

  it("shrinks the radius for a short bar and draws nothing for an empty one", () => {
    // 3px tall: the radius drops to 3, so the corner curve starts right at the base.
    expect(roundedBarPath(0, 20, 100, 97, 6)).toBe("M0.0,100.0V100.0Q0.0,97.0 3.0,97.0H17.0Q20.0,97.0 20.0,100.0V100.0Z");
    expect(roundedBarPath(0, 20, 100, 100)).toBe("");
  });
});
