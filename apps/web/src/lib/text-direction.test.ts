import { describe, expect, it } from "vitest";
import { textDirection } from "./text-direction";

describe("textDirection", () => {
  it("follows the first strong letter, so mixed titles keep their real word order", () => {
    expect(textDirection("לבנות millioner declaration חדש")).toBe("rtl");
    expect(textDirection("Maneater")).toBe("ltr");
    expect(textDirection("vision board לסיים")).toBe("ltr");
    expect(textDirection("3 לקנות x")).toBe("rtl");
  });

  it("leaves text without letters to the page", () => {
    expect(textDirection("123 !")).toBeUndefined();
    expect(textDirection("")).toBeUndefined();
    expect(textDirection(null)).toBeUndefined();
  });
});
