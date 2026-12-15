import { describe, expect, it } from "vitest";
import {
  addDays,
  combine,
  monthGrid,
  overlapsDay,
  parseDateString,
  placeInLanes,
  shiftAnchor,
  startOfWeek,
  toDateString,
  toTimeString,
  visibleRange,
} from "./date-utils";

const at = (day: number, hour = 0, minute = 0) => new Date(2026, 10, day, hour, minute); // November 2026

describe("date helpers", () => {
  it("starts the week on Sunday", () => {
    // 15 Nov 2026 is a Sunday.
    expect(toDateString(startOfWeek(at(18, 14)))).toBe("2026-11-15");
    expect(toDateString(startOfWeek(at(15)))).toBe("2026-11-15");
    expect(toDateString(startOfWeek(at(14)))).toBe("2026-11-08");
  });

  it("formats and parses local dates and times", () => {
    expect(toDateString(at(5))).toBe("2026-11-05");
    expect(toTimeString(at(5, 9, 5))).toBe("09:05");
    expect(parseDateString("2026-11-05").getTime()).toBe(at(5).getTime());
    expect(combine("2026-11-05", "09:05").getTime()).toBe(at(5, 9, 5).getTime());
  });

  it("adds days across a month end", () => {
    expect(toDateString(addDays(at(30), 2))).toBe("2026-12-02");
  });
});

describe("week start setting", () => {
  it("starts the week on Monday when asked", () => {
    expect(toDateString(startOfWeek(at(18, 14), "monday"))).toBe("2026-11-16");
    expect(toDateString(startOfWeek(at(16), "monday"))).toBe("2026-11-16");
    // A Sunday belongs to the week that began the Monday before.
    expect(toDateString(startOfWeek(at(15), "monday"))).toBe("2026-11-09");
    expect(toDateString(startOfWeek(at(15), "sunday"))).toBe("2026-11-15");
  });

  it("lays the month grid and the visible range out from Monday", () => {
    const days = monthGrid(at(18), "monday");
    expect(days).toHaveLength(42);
    expect(toDateString(days[0]!)).toBe("2026-10-26");
    expect(days[0]!.getDay()).toBe(1);
    expect(days[6]!.getDay()).toBe(0);
    const week = visibleRange("week", at(18, 14), "monday");
    expect([toDateString(week.from), toDateString(week.to)]).toEqual(["2026-11-16", "2026-11-23"]);
    expect(toDateString(visibleRange("month", at(18), "monday").from)).toBe("2026-10-26");
  });
});

describe("monthGrid / visibleRange / shiftAnchor", () => {
  it("shows only the full weeks the month spans", () => {
    const days = monthGrid(at(18));
    expect(days).toHaveLength(35);
    expect(toDateString(days[0]!)).toBe("2026-11-01");
    expect(toDateString(days[34]!)).toBe("2026-12-05");
    expect(days[0]!.getDay()).toBe(0);
  });

  it("uses 5 rows for December 2026 (no empty sixth week)", () => {
    const days = monthGrid(new Date(2026, 11, 15));
    expect(days).toHaveLength(35);
    expect(toDateString(days[0]!)).toBe("2026-11-29");
    expect(toDateString(days[34]!)).toBe("2027-01-02");
  });

  it("uses 4 rows for a February that starts on the first day of the week", () => {
    expect(monthGrid(new Date(2026, 1, 10))).toHaveLength(28);
  });

  it("gives the span of each view", () => {
    const range = (view: Parameters<typeof visibleRange>[0]) => {
      const { from, to } = visibleRange(view, at(18, 14));
      return [toDateString(from), toDateString(to)];
    };
    expect(range("month")).toEqual(["2026-11-01", "2026-12-06"]);
    expect(range("week")).toEqual(["2026-11-15", "2026-11-22"]);
    expect(range("day")).toEqual(["2026-11-18", "2026-11-19"]);
    expect(range("agenda")).toEqual(["2026-11-18", "2026-12-18"]);
  });

  it("steps by the size of the view", () => {
    expect(toDateString(shiftAnchor("month", at(18), 1))).toBe("2026-12-01");
    expect(toDateString(shiftAnchor("week", at(18), -1))).toBe("2026-11-11");
    expect(toDateString(shiftAnchor("day", at(18), 1))).toBe("2026-11-19");
  });
});

describe("overlapsDay", () => {
  it("treats the end as exclusive", () => {
    const allDay = { start: at(18), end: at(19) };
    expect(overlapsDay(allDay, at(18, 12))).toBe(true);
    expect(overlapsDay(allDay, at(19))).toBe(false);
    expect(overlapsDay({ start: at(18, 23), end: at(19, 1) }, at(19))).toBe(true);
  });
});

describe("placeInLanes", () => {
  const span = (id: string, from: number, to: number) => ({ id, start: at(18, from), end: at(18, to) });
  const layout = (items: ReturnType<typeof span>[]) => Object.fromEntries(placeInLanes(items).map((p) => [p.item.id, `${p.lane}/${p.lanes}`]));

  it("gives a lone event the full width", () => {
    expect(layout([span("a", 9, 10)])).toEqual({ a: "0/1" });
  });

  it("puts overlapping events side by side", () => {
    expect(layout([span("a", 9, 11), span("b", 10, 12)])).toEqual({ a: "0/2", b: "1/2" });
  });

  it("reuses a column once it is free, keeping the group's width", () => {
    expect(layout([span("a", 9, 12), span("b", 9, 10), span("c", 10, 11)])).toEqual({ a: "0/2", b: "1/2", c: "1/2" });
  });

  it("starts a new group after a gap", () => {
    expect(layout([span("a", 9, 10), span("b", 9, 10), span("c", 14, 15)])).toEqual({ a: "0/2", b: "1/2", c: "0/1" });
  });

  it("back-to-back events do not overlap", () => {
    expect(layout([span("a", 9, 10), span("b", 10, 11)])).toEqual({ a: "0/1", b: "0/1" });
  });
});
