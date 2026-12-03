import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareMessages, flatten, placeholders, scanSource } from "./i18n-check.mjs";

describe("placeholders", () => {
  it("finds simple, typed and nested ICU arguments but not plural selectors", () => {
    expect(placeholders("Hello {name}")).toEqual(["name"]);
    expect(placeholders("{n, number} items")).toEqual(["n"]);
    expect(placeholders("{count, plural, one {# item by {user}} other {# items}}")).toEqual(["count", "user"]);
    expect(placeholders("plain")).toEqual([]);
  });
});

describe("compareMessages", () => {
  it("passes for the same keys and placeholders, whatever the plural categories", () => {
    const he = { a: { b: "שלום {name}" }, c: "{n, plural, one {פריט} two {# פריטים} other {# פריטים}}" };
    const en = { a: { b: "Hello {name}" }, c: "{n, plural, one {# item} other {# items}}" };
    expect(compareMessages(he, en)).toEqual([]);
  });
  it("reports keys missing on either side, including array items", () => {
    const problems = compareMessages({ a: "x", list: ["1", "2"] }, { b: "y", list: ["1"] });
    expect(problems).toContain("missing in en.json: a");
    expect(problems).toContain("missing in he.json: b");
    expect(problems).toContain("missing in en.json: list.1");
  });
  it("reports a placeholder that differs", () => {
    expect(compareMessages({ a: "{x} {y}" }, { a: "{x}" })).toEqual(["placeholder mismatch in a: he {x,y} vs en {x}"]);
  });
  it("flatten uses dotted keys", () => {
    expect(flatten({ a: { b: "x", c: ["y"] } })).toEqual({ "a.b": "x", "a.c.0": "y" });
  });
  it("the real he.json and en.json are in step", () => {
    const read = (f) => JSON.parse(readFileSync(new URL(`../packages/core/messages/${f}`, import.meta.url), "utf8"));
    expect(compareMessages(read("he.json"), read("en.json"))).toEqual([]);
  });
});

describe("scanSource", () => {
  const scan = (jsx, terms = ["Nexus"]) => scanSource(`export const A = () => (${jsx});`, terms).map((f) => f.text);
  it("flags JSX text and text attributes", () => {
    expect(scan(`<p>Hello there</p>`)).toEqual(["Hello there"]);
    expect(scan(`<input placeholder="Search" aria-label="Find" />`)).toEqual(["Search", "Find"]);
    expect(scan(`<img alt="logo" title='x y' />`)).toEqual(["logo", "x y"]);
    expect(scan(`<p>{ok ? "Yes" : "No"}</p>`)).toEqual(["Yes", "No"]);
    expect(scan(`<p>{"Literal"}</p>`)).toEqual(["Literal"]);
  });
  it("ignores translated text, class names, symbols, brand names and URLs", () => {
    expect(scan(`<p className="flex gap-2">{t("a")}</p>`)).toEqual([]);
    expect(scan(`<span>·</span>`)).toEqual([]);
    expect(scan(`<span>12 / 30</span>`)).toEqual([]);
    expect(scan(`<b>Nexus</b>`)).toEqual([]);
    expect(scan(`<input placeholder="http://192.168.1.10:8123" />`)).toEqual([]);
    expect(scan(`<input placeholder={t("x")} aria-label={label} />`)).toEqual([]);
  });
  it("reports the line number", () => {
    expect(scanSource("const a = 1;\nconst b = <p>\n  Hi\n</p>;", [])[0].line).toBe(3);
  });
});
