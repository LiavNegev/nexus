import { describe, expect, it } from "vitest";
import { formatNumericDate } from "./format";

describe("formatNumericDate", () => {
  const date = new Date(2026, 10, 5); // 5 November 2026, local

  it("orders day, month and year as chosen", () => {
    expect(formatNumericDate(date, "dmy", "full")).toBe("05/11/2026");
    expect(formatNumericDate(date, "mdy", "full")).toBe("11/05/2026");
    expect(formatNumericDate(date, "ymd", "full")).toBe("2026-11-05");
  });

  it("can show a short year or none", () => {
    expect(formatNumericDate(date, "dmy", "short")).toBe("05/11/26");
    expect(formatNumericDate(date, "dmy")).toBe("05/11");
    expect(formatNumericDate(date, "mdy")).toBe("11/05");
    expect(formatNumericDate(date, "ymd")).toBe("11-05");
  });

  it("reads plain calendar days in UTC when asked", () => {
    expect(formatNumericDate(new Date("2026-11-05T12:00:00Z"), "dmy", "none", true)).toBe("05/11");
  });
});
