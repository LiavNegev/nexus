"use client";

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
