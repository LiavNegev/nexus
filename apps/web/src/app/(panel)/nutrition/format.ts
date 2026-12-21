"use client";

import { localized } from "@panel/core/nutrition";
import type { FoodUnit } from "@panel/db/schema";
import { useFormatter, type useTranslations } from "next-intl";
import { useCallback } from "react";

export const MACROS = [
  { key: "protein", bar: "bg-protein", text: "text-protein" },
  { key: "carbs", bar: "bg-carbs", text: "text-carbs" },
  { key: "fat", bar: "bg-fat", text: "text-fat" },
] as const;

/** Whole numbers above 10, one decimal below (3.5 g of fat, 120 g of protein). */
export function useNumber() {
  const format = useFormatter();
  return useCallback((value: number) => format.number(value, { maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 }), [format]);
}

type T = ReturnType<typeof useTranslations<"nutrition">>;

/** "150 g", "250 ml", "2 slices". */
export function amountText(t: T, amount: number, unit: FoodUnit, unitLabel: string | null): string {
  const value = Number.isInteger(amount) ? String(amount) : amount.toFixed(1);
  if (unit === "unit") return unitLabel ? `${value} × ${unitLabel}` : t("units.count", { count: amount });
  return t(`units.amount_${unit}`, { value });
}

/** An entry's name and unit label in the app's language, when it came from a base food. */
export function entryText(entry: { name: string; unitLabel: string | null; names?: { he: string; en: string } | null; unitLabels?: { he: string; en: string } | null }, locale: "he" | "en") {
  return {
    name: entry.names ? localized(entry.names.he, entry.names.en, locale) || entry.name : entry.name,
    unitLabel: entry.unitLabels ? localized(entry.unitLabels.he, entry.unitLabels.en, locale) || entry.unitLabel : entry.unitLabel,
  };
}
