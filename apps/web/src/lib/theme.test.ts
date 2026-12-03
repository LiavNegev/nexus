import { describe, expect, it } from "vitest";
import { defaultLocale, direction, resolveLocale } from "../i18n/config";
import { initialHtmlTheme, resolveTheme } from "./theme";

describe("resolveTheme", () => {
  it("uses the user's saved theme and falls back to system", () => {
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("system")).toBe("system");
    expect(resolveTheme(null)).toBe("system");
    expect(resolveTheme(undefined)).toBe("system");
    expect(resolveTheme("purple")).toBe("system");
  });
  it("renders an attribute only for an explicit choice", () => {
    expect(initialHtmlTheme("system")).toEqual({});
    expect(initialHtmlTheme("dark")).toEqual({ "data-theme": "dark", style: { colorScheme: "dark" } });
    expect(initialHtmlTheme("light")["data-theme"]).toBe("light");
  });
});

describe("resolveLocale", () => {
  it("prefers the user, then the cookie, then the default", () => {
    expect(resolveLocale("en", "he")).toBe("en");
    expect(resolveLocale(null, "en")).toBe("en");
    expect(resolveLocale(undefined, "xx")).toBe(defaultLocale);
    expect(resolveLocale(null, undefined)).toBe("he");
  });
  it("sets direction from the locale", () => {
    expect(direction("he")).toBe("rtl");
    expect(direction("en")).toBe("ltr");
  });
});
