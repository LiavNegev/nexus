import { describe, expect, it } from "vitest";
import { addMonths, monthsInRange, partialFirstMonth, runningTotals, summarize } from "./cash-flow-data";

describe("addMonths", () => {
  it("crosses year ends both ways", () => {
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-11", -11)).toBe("2025-12");
  });
});

describe("monthsInRange", () => {
  const months = [
    { month: "2026-08", income: 0, expenses: 290 },
    { month: "2026-09", income: 16146, expenses: 8815 },
    { month: "2026-11", income: 11953, expenses: 8909 },
  ];

  it("keeps the last months and fills a quiet month with zeros", () => {
    expect(monthsInRange(months, "2026-11", 3)).toEqual([
      { month: "2026-09", income: 16146, expenses: 8815 },
      { month: "2026-10", income: 0, expenses: 0 },
      { month: "2026-11", income: 11953, expenses: 8909 },
    ]);
  });

  it("starts at the first month with data instead of showing empty bars", () => {
    expect(monthsInRange(months, "2026-11", 12).map((m) => m.month)).toEqual(["2026-08", "2026-09", "2026-10", "2026-11"]);
  });

  it("is empty without data", () => {
    expect(monthsInRange([], "2026-11", 3)).toEqual([]);
  });
});

describe("runningTotals", () => {
  it("adds up from the 1st to today, also over quiet days", () => {
    const days = [
      { day: "2026-11-01", income: 0, expenses: 100 },
      { day: "2026-11-03", income: 5000, expenses: 50.5 },
    ];
    expect(runningTotals(days, "2026-11-04")).toEqual([
      { day: "2026-11-01", income: 0, expenses: 100 },
      { day: "2026-11-02", income: 0, expenses: 100 },
      { day: "2026-11-03", income: 5000, expenses: 150.5 },
      { day: "2026-11-04", income: 5000, expenses: 150.5 },
    ]);
  });
});

describe("partialFirstMonth", () => {
  it("is the first month of a history that starts within the year on hand", () => {
    expect(partialFirstMonth([{ month: "2026-08", income: 0, expenses: 290 }, { month: "2026-09", income: 1, expenses: 1 }], "2026-11")).toBe("2026-08");
  });

  it("is null when the history fills all 12 months (it started earlier) or is empty", () => {
    expect(partialFirstMonth([{ month: "2025-12", income: 1, expenses: 1 }], "2026-11")).toBeNull();
    expect(partialFirstMonth([], "2026-11")).toBeNull();
  });
});

describe("summarize", () => {
  const months = [
    { month: "2026-08", income: 0, expenses: 290 },
    { month: "2026-09", income: 12000, expenses: 9000 },
    { month: "2026-10", income: 10000, expenses: 13000 },
    { month: "2026-11", income: 6000, expenses: 2000 },
  ];

  it("totals everything shown but averages only complete months", () => {
    expect(summarize(months, "2026-11", "2026-08")).toEqual({
      income: 28000,
      expenses: 24290,
      net: 3710,
      averageIncome: 11000,
      averageExpenses: 11000,
    });
  });

  it("has no average when no month shown is complete", () => {
    expect(summarize([months[3]!], "2026-11", "2026-08")).toMatchObject({ income: 6000, averageIncome: null, averageExpenses: null });
    expect(summarize([], "2026-11", null)).toEqual({ income: 0, expenses: 0, net: 0, averageIncome: null, averageExpenses: null });
  });
});
