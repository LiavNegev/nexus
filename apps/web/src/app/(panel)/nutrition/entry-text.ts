import { localized } from "@panel/core/nutrition";

/** An entry's name and unit label in the app's language, when it came from a base food. */
export function entryText(entry: { name: string; unitLabel: string | null; names?: { he: string; en: string } | null; unitLabels?: { he: string; en: string } | null }, locale: "he" | "en") {
  return {
    name: entry.names ? localized(entry.names.he, entry.names.en, locale) || entry.name : entry.name,
    unitLabel: entry.unitLabels ? localized(entry.unitLabels.he, entry.unitLabels.en, locale) || entry.unitLabel : entry.unitLabel,
  };
}
