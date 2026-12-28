"use client";

import { isCountUnit, mealForHour } from "@panel/core/nutrition";
import type { FoodUnit, UnitKind } from "@panel/db/schema";
import { useFormatter, useLocale, type useTranslations } from "next-intl";
import { useCallback } from "react";
import { ownLabel, shownAmount, type AmountOption } from "./amounts";

export { entryText } from "./entry-text";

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

export const useLang = () => (useLocale() === "en" ? "en" : "he");

/** The meal closest to the time on this device: the first choice wherever nothing says which one. */
export const mealNow = () => mealForHour(new Date().getHours());

export type T = ReturnType<typeof useTranslations<"nutrition">>;

/** "150 g", "250 mg", "2 slices", "2 × cup". */
export function amountText(t: T, amount: number, unit: FoodUnit, unitLabel: string | null, unitKind: UnitKind | null = null): string {
  const shown = shownAmount(amount, unit);
  if (shown.unit !== "unit") return t(`units.amount_${shown.unit}`, { value: shown.value });
  const label = ownLabel(unitKind, unitLabel);
  return label ? `${shown.value} × ${label}` : t(`units.count_${unitKind ?? "unit"}`, { count: Number(shown.value) });
}

/** A number in the unit chosen in an amount field. */
export function optionAmountText(t: T, amount: number, option: AmountOption): string {
  if (isCountUnit(option.unit)) return amountText(t, amount, "unit", option.label, option.label ? null : option.unit);
  return t(`units.amount_${option.unit}`, { value: String(amount) });
}

export const optionName = (t: T, option: AmountOption) => option.label ?? t(`units.pick.${option.unit}`);

/** What a food's values are for: "per 100 g", "per slice", "per cup". */
export function basisText(t: T, food: { unit: FoodUnit; unitKind: UnitKind | null; unitLabel: string | null }): string {
  if (food.unit !== "unit") return t(`units.per100_${food.unit}`);
  const label = ownLabel(food.unitKind, food.unitLabel);
  return label ? t("units.perNamed", { label }) : t(`units.per_${food.unitKind ?? "unit"}`);
}
