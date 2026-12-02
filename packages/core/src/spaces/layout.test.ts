import { describe, expect, it } from "vitest";
import { phoneOrder, sameLayout, validateLayout, type Layout } from "./layout";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const block = (over: Record<string, unknown>) => ({ id: "b", type: "heading", grid: { x: 0, y: 0, w: 4, h: 1 }, config: { text: "Hi" }, ...over });
const layout = (blocks: unknown[], columns = 12) => ({ schemaVersion: 1, columns, blocks });

describe("validateLayout", () => {
  it("accepts an empty layout and a realistic one", () => {
    expect(validateLayout(layout([]), "member").ok).toBe(true);
    const result = validateLayout(
      layout([
        block({ id: "h" }),
        block({ id: "s", type: "shopping.list", grid: { x: 0, y: 1, w: 6, h: 4 }, source: { instanceId: id(1) }, config: { showChecked: true }, title: "Groceries" }),
        block({ id: "c", type: "calendar.agenda", grid: { x: 6, y: 1, w: 6, h: 4 }, source: { instanceId: id(2) }, config: { days: 5 } }),
      ]),
      "member",
    );
    expect(result.ok).toBe(true);
  });

  const valid: Record<string, Record<string, unknown>> = {
    heading: { config: { text: "x" } },
    "shopping.list": { source: { instanceId: id(1) } },
    "calendar.agenda": { source: { instanceId: id(1) }, config: { days: 2 } },
    "tasks.list": { source: { instanceId: id(1) }, config: { taskListId: "abc" } },
    "smartHome.room": { source: { instanceId: id(1) }, config: { roomId: "living" } },
    "smartHome.entity": { source: { instanceId: id(1) }, config: { entityId: "light.kitchen" } },
    "printer.status": { source: { instanceId: id(1) }, config: { showCamera: true } },
    "nutrition.today": { source: { instanceId: id(1) } },
    "finance.summary": { source: { instanceId: id(1) } },
  };
  for (const [type, extra] of Object.entries(valid)) {
    it(`accepts ${type}`, () => {
      const b = { id: "x", type, grid: { x: 0, y: 0, w: 4, h: 2 }, ...extra };
      expect(validateLayout(layout([b]), "member").ok).toBe(true);
    });
  }

  it("accepts server.stats for admins and rejects it for members", () => {
    const b = { id: "s", type: "server.stats", grid: { x: 0, y: 0, w: 4, h: 2 } };
    expect(validateLayout(layout([b]), "admin").ok).toBe(true);
    const member = validateLayout(layout([b]), "member");
    expect(member.ok).toBe(false);
    if (!member.ok) expect(member.errors.join()).toMatch(/only for admins/);
  });

  it("rejects what the schema rejects", () => {
    expect(validateLayout(layout([block({ type: "weather.now" })]), "member").ok).toBe(false);
    expect(validateLayout(layout([], 6), "member").ok).toBe(false);
    expect(validateLayout({ schemaVersion: 2, columns: 12, blocks: [] }, "member").ok).toBe(false);
    expect(validateLayout(layout([block({ type: "shopping.list", config: undefined })]), "member").ok).toBe(false); // no source
    expect(validateLayout(layout([block({ type: "shopping.list", source: { instanceId: "nope" } })]), "member").ok).toBe(false);
    expect(validateLayout(layout([block({ grid: { x: 0, y: 0, w: 0, h: 1 } })]), "member").ok).toBe(false);
    expect(validateLayout(layout([block({ config: { text: "" } })]), "member").ok).toBe(false);
    expect(validateLayout("nonsense", "member").ok).toBe(false);
  });

  it("rejects blocks that do not fit the grid", () => {
    const result = validateLayout(layout([block({ grid: { x: 2, y: 0, w: 4, h: 1 } })], 4), "member");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/does not fit in 4 columns/);
  });

  it("rejects overlapping blocks but allows touching ones", () => {
    const a = block({ id: "a", grid: { x: 0, y: 0, w: 4, h: 2 } });
    const touching = block({ id: "b", grid: { x: 4, y: 0, w: 4, h: 2 } });
    const below = block({ id: "c", grid: { x: 0, y: 2, w: 4, h: 2 } });
    expect(validateLayout(layout([a, touching, below]), "member").ok).toBe(true);
    const overlapping = block({ id: "d", grid: { x: 3, y: 1, w: 4, h: 2 } });
    const result = validateLayout(layout([a, overlapping]), "member");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/"a" and "d" overlap/);
  });

  it("rejects duplicate block ids", () => {
    const result = validateLayout(layout([block({ id: "a" }), block({ id: "a", grid: { x: 4, y: 0, w: 4, h: 1 } })]), "member");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/duplicate block id "a"/);
  });
});

describe("phoneOrder", () => {
  const at = (name: string, x: number, y: number) => ({ name, grid: { x, y } });
  it("sorts by y, then x", () => {
    const sorted = phoneOrder([at("c", 6, 1), at("a", 0, 0), at("b", 4, 0), at("d", 0, 1)]);
    expect(sorted.map((b) => b.name)).toEqual(["a", "b", "d", "c"]);
  });
  it("keeps the layout order for equal positions and does not mutate the input", () => {
    const input = [at("first", 0, 0), at("second", 0, 0)];
    expect(phoneOrder(input).map((b) => b.name)).toEqual(["first", "second"]);
    expect(input.map((b) => b.name)).toEqual(["first", "second"]);
  });
});

describe("sameLayout", () => {
  it("ignores key order", () => {
    const a: Layout = { schemaVersion: 1, columns: 12, blocks: [] };
    expect(sameLayout(a, { blocks: [], columns: 12, schemaVersion: 1 })).toBe(true);
    expect(sameLayout(a, { ...a, columns: 8 })).toBe(false);
  });
});
