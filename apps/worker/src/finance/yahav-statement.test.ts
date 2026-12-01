import { describe, expect, it } from "vitest";
import { parseAmount, parseDay, readCurrentBalance } from "./yahav-statement";

/** A row as the library reads it: [0] the whole row, [1] date, [2] reference, [3] text, [4] debit, [5] credit, [6] balance. */
const row = (date: string, debit: string, credit: string, balance: string) => [`${date} …`, date, "123", "פעולה", debit, credit, balance, balance, "", ""];

describe("parseAmount", () => {
  it("reads the ways a bank writes money", () => {
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("-1,234.56")).toBe(-1234.56);
    expect(parseAmount("1,234.56-")).toBe(-1234.56);
    expect(parseAmount(" ₪ 980 ")).toBe(980);
    expect(parseAmount("0.00")).toBe(0);
  });

  it("gives null, never 0, for anything that is not an amount", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
    expect(parseAmount("12/11/2026")).toBeNull();
    expect(parseAmount("abc12")).toBeNull();
    expect(parseAmount("1,23")).toBeNull();
  });
});

describe("parseDay", () => {
  it("turns the bank's date into an ISO day", () => {
    expect(parseDay("12/11/2026")).toBe("2026-11-12");
    expect(parseDay("2026-11-12")).toBeNull();
  });
});

describe("readCurrentBalance", () => {
  // Newest first, as the site lists them: 1,000 → -200 → 800 → +1,500 → 2,300.
  const rows = [row("12/11/2026", "", "1,500.00", "2,300.00"), row("10/11/2026", "200.00", "", "800.00"), row("05/11/2026", "", "", "1,000.00")];

  it("takes the newest row's balance once the column agrees with the amounts", () => {
    expect(readCurrentBalance(rows)).toEqual({ ok: true, balance: 2300, checkedPairs: 2 });
  });

  it("works the same when the rows come oldest first", () => {
    expect(readCurrentBalance([...rows].reverse())).toEqual({ ok: true, balance: 2300, checkedPairs: 2 });
  });

  it("refuses a column that does not add up", () => {
    const wrong = [row("12/11/2026", "", "1,500.00", "5.00"), row("10/11/2026", "200.00", "", "7.00"), row("05/11/2026", "", "", "9.00")];
    expect(readCurrentBalance(wrong)).toMatchObject({ ok: false, reason: "inconsistent" });
  });

  it("handles an overdraft written with a trailing minus", () => {
    const overdraft = [row("12/11/2026", "300.00", "", "100.00-"), row("10/11/2026", "", "", "200.00")];
    expect(readCurrentBalance(overdraft)).toEqual({ ok: true, balance: -100, checkedPairs: 1 });
  });

  it("reports when there is nothing to read", () => {
    expect(readCurrentBalance([])).toMatchObject({ ok: false, reason: "no_rows" });
    expect(readCurrentBalance([row("12/11/2026", "5.00", "", "")])).toMatchObject({ ok: false, reason: "no_balance" });
  });

  it("does not trust a single row, which has nothing to be checked against", () => {
    expect(readCurrentBalance([row("12/11/2026", "5.00", "", "95.00")])).toMatchObject({ ok: false, reason: "unverified" });
  });
});
