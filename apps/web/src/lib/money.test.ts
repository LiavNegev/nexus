import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney", () => {
  it("uses one decimals rule per precision", () => {
    expect(formatMoney("en", 1234.5)).toBe("₪1,234.50");
    expect(formatMoney("en", 1234.5, { precision: "whole" })).toBe("₪1,235");
  });

  it("gives Hebrew amounts one layout, without right-to-left marks", () => {
    const plain = formatMoney("he", 49000, { precision: "whole" });
    expect(plain).not.toContain("‏");
    expect(plain).toBe("49,000 ₪");
    expect(formatMoney("he", 2700, { precision: "whole", signed: true })).toBe("‎+2,700 ₪");
    expect(formatMoney("he", -14092, { precision: "whole" })).toMatch(/^‎?-14,092 ₪$/);
  });

  it("falls back for a currency code Intl does not know", () => {
    expect(formatMoney("en", 5, { currency: "NOT-A-CODE", signed: true })).toBe("+5.00 NOT-A-CODE");
  });
});
