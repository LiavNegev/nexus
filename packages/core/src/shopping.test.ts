import { describe, expect, it } from "vitest";
import { computeReminder, learnCycleDays, snoozeUntil } from "./shopping";

const day = (n: number, hour = 10) => new Date(Date.UTC(2026, 0, 1 + n, hour));

describe("learnCycleDays", () => {
  it("needs three purchases", () => {
    expect(learnCycleDays([])).toBeNull();
    expect(learnCycleDays([day(0), day(7)])).toBeNull();
    expect(learnCycleDays([day(0), day(7), day(14)])).toBe(7);
  });

  it("uses the median, so one unusual gap does not skew it", () => {
    // gaps: 7, 7, 30, 7, 8 -> median 7
    expect(learnCycleDays([day(0), day(7), day(14), day(44), day(51), day(59)])).toBe(7);
  });

  it("averages the two middle gaps for an even count", () => {
    // gaps: 6, 10 -> 8
    expect(learnCycleDays([day(0), day(6), day(16)])).toBe(8);
  });

  it("counts several purchases on one day once, in any order", () => {
    expect(learnCycleDays([day(14), day(0, 9), day(0, 18), day(7)])).toBe(7);
    expect(learnCycleDays([day(0, 9), day(0, 18), day(7)])).toBeNull();
  });

  it("follows recent habits: only the last six gaps count", () => {
    const old = [0, 30, 60, 90].map((n) => day(n));
    const recent = [97, 104, 111, 118, 125, 132].map((n) => day(n));
    expect(learnCycleDays([...old, ...recent])).toBe(7);
  });
});

describe("computeReminder", () => {
  const base = { cycleDays: null, learnedCycleDays: null, lastPurchasedAt: day(0), snoozedUntil: null };

  it("has no due date without a cycle or without a purchase", () => {
    expect(computeReminder(base)).toEqual({ cycleDays: null, source: null, dueAt: null });
    expect(computeReminder({ ...base, cycleDays: 7, lastPurchasedAt: null }).dueAt).toBeNull();
  });

  it("prefers the fixed cycle over the learned one", () => {
    const reminder = computeReminder({ ...base, cycleDays: 14, learnedCycleDays: 7 });
    expect(reminder).toEqual({ cycleDays: 14, source: "fixed", dueAt: day(14) });
  });

  it("falls back to the learned cycle", () => {
    expect(computeReminder({ ...base, learnedCycleDays: 7 })).toEqual({ cycleDays: 7, source: "learned", dueAt: day(7) });
  });

  it("a snooze pushes the reminder later, never earlier", () => {
    expect(computeReminder({ ...base, cycleDays: 7, snoozedUntil: day(10) }).dueAt).toEqual(day(10));
    expect(computeReminder({ ...base, cycleDays: 7, snoozedUntil: day(3) }).dueAt).toEqual(day(7));
  });
});

describe("snoozeUntil", () => {
  it("waits a quarter of the cycle, between 2 and 14 days", () => {
    expect(snoozeUntil(7, day(0))).toEqual(day(2));
    expect(snoozeUntil(28, day(0))).toEqual(day(7));
    expect(snoozeUntil(365, day(0))).toEqual(day(14));
    expect(snoozeUntil(null, day(0))).toEqual(day(2));
  });
});
