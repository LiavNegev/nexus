import { formatMessage } from "@panel/core/message-format";
import en from "@panel/core/messages/en.json";
import he from "@panel/core/messages/he.json";
import { createTranslator } from "next-intl";
import { expect, it } from "vitest";

// The worker formats notification texts itself (message-format.ts). It must give what next-intl gives.
const samples = [0, 1, 2, 5, 1200].flatMap((n) => ["breakfast", "install", "x"].map((word) => ({ n, word })));

function messages(node: object, path = ""): [string, string][] {
  return Object.entries(node).flatMap(([key, value]) => (typeof value === "string" ? [[path + key, value] as [string, string]] : messages(value as object, `${path}${key}.`)));
}

it.each([
  ["he", he],
  ["en", en],
] as const)("notification texts in %s", (locale, catalog) => {
  const t = createTranslator({ locale, messages: catalog as typeof he }) as unknown as (key: string, values: object) => string;
  for (const [key, message] of messages(catalog.notifications.kinds)) {
    for (const { n, word } of samples) {
      const values = { count: n, pct: n, code: n, daysBefore: n, meal: word, action: word, name: "web {1}", names: "a, b", label: "data", title: "T", time: "14:30" };
      expect(formatMessage(message, values, locale).replace(/[\u2068\u2069]/g, "")).toBe(t(`notifications.kinds.${key}`, values));
    }
  }
});
