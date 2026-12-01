import { describe, expect, it } from "vitest";
import { mapAccount, mapTransaction, normalizeCurrency, readMarkedError, type LibraryTransaction } from "./scraper-mapping";

const txn = (overrides: Partial<LibraryTransaction> = {}): LibraryTransaction => ({
  identifier: 123,
  date: "2026-11-10T10:00:00.000Z",
  processedDate: "2026-12-02T00:00:00.000Z",
  originalAmount: -50,
  originalCurrency: "ILS",
  chargedAmount: -50,
  chargedCurrency: "ILS",
  description: "  סופר  ",
  status: "completed",
  ...overrides,
});

describe("normalizeCurrency", () => {
  it("reads every way the sites write shekels", () => {
    expect(normalizeCurrency(undefined)).toBe("ILS");
    expect(normalizeCurrency("")).toBe("ILS");
    expect(normalizeCurrency("₪")).toBe("ILS");
    expect(normalizeCurrency("nis")).toBe("ILS");
    expect(normalizeCurrency(" ILS ")).toBe("ILS");
  });

  it("maps symbols and keeps codes", () => {
    expect(normalizeCurrency("$")).toBe("USD");
    expect(normalizeCurrency("€")).toBe("EUR");
    expect(normalizeCurrency("gbp")).toBe("GBP");
  });
});

describe("mapTransaction", () => {
  it("does not mark a pending Cal shekel purchase as foreign", () => {
    // Cal: purchase currency as a symbol, no charge currency until it settles.
    const mapped = mapTransaction(txn({ originalCurrency: "₪", chargedCurrency: undefined, status: "pending", identifier: undefined }));
    expect(mapped).toMatchObject({ currency: "ILS", originalAmount: null, originalCurrency: null, pending: true, identifier: null });
  });

  it("keeps the original amount of a real foreign purchase", () => {
    const mapped = mapTransaction(txn({ originalAmount: -20, originalCurrency: "USD", chargedAmount: -74.3, chargedCurrency: "ILS" }));
    expect(mapped).toMatchObject({ amount: -74.3, currency: "ILS", originalAmount: -20, originalCurrency: "USD" });
  });

  it("treats the same currency written two ways as the same", () => {
    expect(mapTransaction(txn({ originalCurrency: "ILS", chargedCurrency: "₪" }))).toMatchObject({ originalCurrency: null, originalAmount: null });
  });

  it("drops rows without a usable date or amount", () => {
    expect(mapTransaction(txn({ date: "not a date" }))).toBeNull();
    expect(mapTransaction(txn({ chargedAmount: Number.NaN }))).toBeNull();
  });

  it("cleans text, installments and identifiers", () => {
    expect(mapTransaction(txn({ installments: { number: 2, total: 6 }, memo: "  ", category: " מזון " }))).toMatchObject({
      identifier: "123",
      description: "סופר",
      memo: null,
      installmentNumber: 2,
      installmentTotal: 6,
      providerCategory: "מזון",
    });
    expect(mapTransaction(txn({ description: "   " }))?.description).toBe("—");
  });
});

describe("mapAccount", () => {
  it("keeps a reported balance and leaves a missing one empty", () => {
    expect(mapAccount({ accountNumber: "1", balance: -1200, txns: [] }).balance).toBe(-1200);
    expect(mapAccount({ accountNumber: "1", txns: [] }).balance).toBeNull();
    expect(mapAccount({ accountNumber: "1", balance: Number.NaN, txns: [] }).balance).toBeNull();
  });

  it("skips unusable rows and keeps the rest", () => {
    expect(mapAccount({ accountNumber: "1", txns: [txn(), txn({ date: "" })] }).transactions).toHaveLength(1);
  });
});

describe("readMarkedError", () => {
  it("reads our own error type marker", () => {
    expect(readMarkedError("[otp_required] Asks for a code")).toEqual({ errorType: "otp_required", message: "Asks for a code" });
  });

  it("ignores unmarked messages and unknown markers", () => {
    expect(readMarkedError("Navigation timeout of 60000 ms exceeded")).toBeNull();
    expect(readMarkedError("[something] text")).toBeNull();
  });
});
