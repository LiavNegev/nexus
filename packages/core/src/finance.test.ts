import { describe, expect, it } from "vitest";
import {
  addDays,
  buildNetWorthSeries,
  deriveMissingDays,
  FINANCE_PROVIDERS,
  israelDay,
  reconstructBalances,
  syncStartDate,
  transactionKeys,
  validateCredentials,
  type FetchedTransaction,
} from "./finance";

const txn = (overrides: Partial<FetchedTransaction> = {}): FetchedTransaction => ({
  identifier: null,
  date: new Date("2026-11-10T10:00:00Z"),
  processedDate: null,
  description: "סופר",
  memo: null,
  amount: -120.5,
  currency: "ILS",
  originalAmount: null,
  originalCurrency: null,
  pending: false,
  installmentNumber: null,
  installmentTotal: null,
  providerCategory: null,
  ...overrides,
});

describe("validateCredentials", () => {
  it("accepts exactly the provider's fields", () => {
    expect(validateCredentials("yahav", { username: "u", nationalID: "123", password: "p", extra: "ignored" })).toEqual({
      username: "u",
      nationalID: "123",
      password: "p",
    });
  });

  it("rejects missing, empty or non-text fields", () => {
    expect(validateCredentials("yahav", { username: "u", password: "p" })).toBeNull();
    expect(validateCredentials("max", { username: "", password: "p" })).toBeNull();
    expect(validateCredentials("max", { username: "u", password: 123 })).toBeNull();
  });

  it("marks only passwords as secret", () => {
    for (const provider of Object.values(FINANCE_PROVIDERS)) {
      expect(provider.fields.filter((field) => field.secret).map((field) => field.name)).toEqual(["password"]);
    }
  });
});

describe("transactionKeys", () => {
  it("is stable across syncs", () => {
    expect(transactionKeys([txn()])).toEqual(transactionKeys([txn({ memo: "changed memo", pending: true })]));
  });

  it("differs when amount, day, description or installment differ", () => {
    const base = transactionKeys([txn()])[0];
    expect(transactionKeys([txn({ amount: -120.51 })])[0]).not.toBe(base);
    expect(transactionKeys([txn({ date: new Date("2026-11-11T10:00:00Z") })])[0]).not.toBe(base);
    expect(transactionKeys([txn({ description: "מכולת" })])[0]).not.toBe(base);
    expect(transactionKeys([txn({ installmentNumber: 2 })])[0]).not.toBe(base);
  });

  it("keeps two identical purchases apart, consistently", () => {
    const first = transactionKeys([txn(), txn()]);
    expect(first[0]).not.toBe(first[1]);
    expect(transactionKeys([txn(), txn()])).toEqual(first);
    // The first of the pair matches a lone occurrence, so a later second purchase adds one row.
    expect(transactionKeys([txn()])[0]).toBe(first[0]);
  });
});

describe("syncStartDate", () => {
  const now = new Date("2026-11-14T00:00:00Z");
  it("goes back a year on the first sync and 45 days afterwards", () => {
    expect(syncStartDate(null, now).toISOString().slice(0, 10)).toBe("2025-11-14");
    expect(syncStartDate(new Date("2026-11-13T00:00:00Z"), now).toISOString().slice(0, 10)).toBe("2026-09-30");
  });
});

describe("israelDay and addDays", () => {
  it("uses the calendar day in Israel, not UTC", () => {
    // 23:30 UTC on Nov 15 is already Nov 16 in Israel (UTC+2).
    expect(israelDay(new Date("2026-11-15T23:30:00Z"))).toBe("2026-11-16");
    expect(israelDay(new Date("2026-11-15T21:00:00Z"))).toBe("2026-11-15");
  });

  it("moves across month and year ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });
});

describe("reconstructBalances", () => {
  const dailyNet = new Map([
    ["2026-11-10", -200],
    ["2026-11-12", 1500],
    ["2026-11-16", -100],
  ]);

  it("works today's balance back through the transactions, oldest first, up to yesterday", () => {
    // Today 2,300 after -100 today: 2,400 at the end of the 15th, back to 1,000 before the 10th.
    expect(reconstructBalances(2300, "2026-11-16", dailyNet, "2026-11-09")).toEqual([
      { day: "2026-11-09", balance: 1100 },
      { day: "2026-11-10", balance: 900 },
      { day: "2026-11-11", balance: 900 },
      { day: "2026-11-12", balance: 2400 },
      { day: "2026-11-13", balance: 2400 },
      { day: "2026-11-14", balance: 2400 },
      { day: "2026-11-15", balance: 2400 },
    ]);
  });

  it("returns nothing when there are no past days to fill", () => {
    expect(reconstructBalances(100, "2026-11-16", dailyNet, "2026-11-16")).toEqual([]);
  });

  it("takes out rows dated after today that the balance already contains", () => {
    // A value-dated charge of -300 listed for the 18th is already in today's 2,300.
    const withFuture = new Map([...dailyNet, ["2026-11-18", -300]]);
    expect(reconstructBalances(2300, "2026-11-16", withFuture, "2026-11-15", true)).toEqual([{ day: "2026-11-15", balance: 2700 }]);
    expect(reconstructBalances(2300, "2026-11-16", withFuture, "2026-11-15")).toEqual([{ day: "2026-11-15", balance: 2400 }]);
  });

  it("keeps whole agorot instead of piling up rounding errors", () => {
    const many = new Map(Array.from({ length: 30 }, (_, i) => [addDays("2026-10-01", i), -0.1] as const));
    const result = reconstructBalances(10, "2026-10-31", many, "2026-10-01");
    expect(result[0]).toEqual({ day: "2026-10-01", balance: 12.9 });
  });
});

describe("deriveMissingDays", () => {
  const dailyNet = new Map([
    ["2026-11-01", 1000],
    ["2026-11-03", -200],
    ["2026-11-06", 50],
  ]);

  it("fills from the first transaction to the day before the only reported balance", () => {
    expect(deriveMissingDays([{ day: "2026-11-07", balance: 850 }], "2026-11-07", dailyNet, "2026-11-01")).toEqual([
      { day: "2026-11-01", balance: 1000 },
      { day: "2026-11-02", balance: 1000 },
      { day: "2026-11-03", balance: 800 },
      { day: "2026-11-04", balance: 800 },
      { day: "2026-11-05", balance: 800 },
      { day: "2026-11-06", balance: 850 },
    ]);
  });

  it("anchors each gap on the nearest later reported balance and skips reported days", () => {
    const reported = [
      { day: "2026-11-07", balance: 900 },
      { day: "2026-11-02", balance: 1000 },
    ];
    expect(deriveMissingDays(reported, "2026-11-07", dailyNet, "2026-11-01")).toEqual([
      { day: "2026-11-01", balance: 1000 },
      // From the 7th's 900 (no rows that day): 900 on the 6th, 850 before the +50, 1,050 before the -200.
      { day: "2026-11-03", balance: 850 },
      { day: "2026-11-04", balance: 850 },
      { day: "2026-11-05", balance: 850 },
      { day: "2026-11-06", balance: 900 },
    ]);
  });

  it("derives nothing before the first reported balance without transactions", () => {
    expect(deriveMissingDays([{ day: "2026-11-04", balance: 800 }], "2026-11-04", new Map(), undefined)).toEqual([]);
  });
});

describe("buildNetWorthSeries", () => {
  it("is empty without snapshots", () => {
    expect(buildNetWorthSeries([], "2026-11-16")).toEqual([]);
  });

  it("carries each account's last balance forward, and its first balance back to the start", () => {
    // The card is connected a day after the bank: it must not show up as a 300 loss on the 14th.
    const series = buildNetWorthSeries(
      [
        { accountId: "bank", day: "2026-11-13", balance: 1000 },
        { accountId: "bank", day: "2026-11-15", balance: 1200 },
        { accountId: "card", day: "2026-11-14", balance: -300 },
        { accountId: "card", day: "2026-11-16", balance: -500 },
      ],
      "2026-11-16",
    );
    expect(series).toEqual([
      { day: "2026-11-13", assets: 1000, liabilities: 300, net: 700 },
      { day: "2026-11-14", assets: 1000, liabilities: 300, net: 700 },
      { day: "2026-11-15", assets: 1200, liabilities: 300, net: 900 },
      { day: "2026-11-16", assets: 1200, liabilities: 500, net: 700 },
    ]);
  });

  it("counts an overdraft as a liability", () => {
    expect(buildNetWorthSeries([{ accountId: "bank", day: "2026-11-16", balance: -450.5 }], "2026-11-16")).toEqual([
      { day: "2026-11-16", assets: 0, liabilities: 450.5, net: -450.5 },
    ]);
  });
});
