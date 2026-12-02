import { describe, expect, it } from "vitest";
import { canPlace, findFreeSpot, reflow, type LayoutBlock } from "./grid";

const b = (id: string, x: number, y: number, w: number, h: number): LayoutBlock => ({ id, type: "heading", grid: { x, y, w, h }, config: { text: id } });

describe("canPlace", () => {
  const blocks = [b("a", 0, 0, 4, 2)];
  it("allows free cells and the block's own spot", () => {
    expect(canPlace(blocks, "b", { x: 4, y: 0, w: 4, h: 2 }, 12)).toBe(true);
    expect(canPlace(blocks, "a", { x: 1, y: 0, w: 4, h: 2 }, 12)).toBe(true);
  });
  it("rejects overlap, overflow and negative positions", () => {
    expect(canPlace(blocks, "b", { x: 3, y: 1, w: 2, h: 1 }, 12)).toBe(false);
    expect(canPlace(blocks, "b", { x: 10, y: 0, w: 4, h: 1 }, 12)).toBe(false);
    expect(canPlace(blocks, "b", { x: -1, y: 0, w: 1, h: 1 }, 12)).toBe(false);
  });
});

describe("findFreeSpot", () => {
  it("fills the row first, then the next", () => {
    expect(findFreeSpot([b("a", 0, 0, 8, 2)], 12, 4, 2)).toEqual({ x: 8, y: 0, w: 4, h: 2 });
    expect(findFreeSpot([b("a", 0, 0, 8, 2)], 12, 6, 2)).toEqual({ x: 0, y: 2, w: 6, h: 2 });
  });
  it("clamps the width to the columns", () => {
    expect(findFreeSpot([], 4, 12, 1)).toEqual({ x: 0, y: 0, w: 4, h: 1 });
  });
});

describe("reflow", () => {
  it("narrows and pushes overlapping blocks down, keeping all blocks and the array order", () => {
    const blocks = [b("right", 8, 0, 4, 2), b("left", 0, 0, 4, 2)];
    const result = reflow(blocks, 4);
    expect(result.map((x) => x.id)).toEqual(["right", "left"]);
    expect(result.find((x) => x.id === "left")!.grid).toEqual({ x: 0, y: 0, w: 4, h: 2 });
    expect(result.find((x) => x.id === "right")!.grid).toEqual({ x: 0, y: 2, w: 4, h: 2 });
  });
});
