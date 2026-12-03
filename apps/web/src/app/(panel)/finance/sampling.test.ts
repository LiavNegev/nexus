import { describe, expect, it } from "vitest";
import { evenlySpaced } from "./sampling";

describe("evenlySpaced", () => {
  it("keeps a short series as it is", () => {
    expect(evenlySpaced([1, 2, 3], 32)).toEqual([1, 2, 3]);
  });

  it("thins a long series to about the target, keeping the first and the newest point", () => {
    const days = Array.from({ length: 91 }, (_, i) => i);
    const shown = evenlySpaced(days, 32);
    expect(shown.length).toBeLessThanOrEqual(33);
    expect(shown.length).toBeGreaterThanOrEqual(23);
    expect(shown[0]).toBe(0);
    expect(shown[shown.length - 1]).toBe(90);
    // Real points only, in order.
    expect([...shown].sort((a, b) => a - b)).toEqual(shown);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("spaces the points evenly back from the newest", () => {
    expect(evenlySpaced([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 6)).toEqual([0, 2, 4, 6, 8, 10]);
    // 12 points into about 6: every 3rd back from the newest, and the first one; only the oldest gap is shorter.
    expect(evenlySpaced([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 6)).toEqual([0, 2, 5, 8, 11]);
  });
});
