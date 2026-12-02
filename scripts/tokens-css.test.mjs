import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CSS_PATH, DARK_SELECTOR, generate, isStale, TOKENS_PATH } from "./tokens-css.mjs";

const tokens = {
  color: { light: { bg: "#fff", text: "#111" }, dark: { bg: "#000", text: "#eee" } },
  radius: { sm: 6 },
  space: { xs: 4 },
  font: { family: { sans: "Heebo" }, size: { md: 16 }, weight: { bold: 700 } },
};

describe("tokens css generator", () => {
  const css = generate(tokens);
  const [light, dark] = css.split(DARK_SELECTOR);

  it("puts light values on :root and dark values on the dark selector", () => {
    expect(light).toContain(":root {");
    expect(light).toContain("--bg: #fff;");
    expect(light).not.toContain("#000");
    expect(dark).toContain("--bg: #000;");
    expect(dark).toContain("--text: #eee;");
  });

  it("sets color-scheme for both themes", () => {
    expect(light).toContain("color-scheme: light;");
    expect(dark).toContain("color-scheme: dark;");
  });

  it("emits non-colour tokens with a prefix that cannot collide with Tailwind", () => {
    expect(light).toContain("--token-radius-sm: 6px;");
    expect(light).toContain("--token-space-xs: 4px;");
    expect(light).toContain("--token-font-size-md: 16px;");
    expect(light).toContain("--token-font-weight-bold: 700;");
    expect(light).toContain('--token-font-family-sans: "Heebo";');
  });

  it("is deterministic and detects a stale file", () => {
    expect(generate(tokens)).toBe(css);
    expect(isStale(tokens, css)).toBe(false);
    expect(isStale(tokens, "")).toBe(true);
    expect(isStale({ ...tokens, color: { ...tokens.color, dark: { ...tokens.color.dark, bg: "#010101" } } }, css)).toBe(true);
  });

  it("the committed tokens.css matches contracts/design-tokens.json", () => {
    const real = JSON.parse(readFileSync(TOKENS_PATH, "utf8"));
    expect(isStale(real, readFileSync(CSS_PATH, "utf8"))).toBe(false);
  });
});
