"use client";

import type { AmountUnit } from "@panel/core/nutrition";
import type { FoodUnit, UnitKind } from "@panel/db/schema";
import { useTranslations } from "next-intl";
import { AmountField } from "./amount-field";
import { measureOptions, type TypedAmount } from "./amounts";
import { PillChoice } from "./parts";

/** What a food's values are for: 100 g, 100 ml, or one unit, slice or serving. */
export type Counted = "g" | "ml" | UnitKind;
const COUNTED: readonly Counted[] = ["g", "ml", "unit", "slice", "serving"];

export const countedAs = (counted: Counted): { unit: FoodUnit; unitKind: UnitKind | null } => (counted === "g" || counted === "ml" ? { unit: counted, unitKind: null } : { unit: "unit", unitKind: counted });
export const countedOf = (food: { unit: FoodUnit; unitKind: UnitKind | null }): Counted => (food.unit === "unit" ? (food.unitKind ?? "unit") : food.unit);

export const usualFor = (counted: Counted): TypedAmount => (counted === "g" || counted === "ml" ? { value: "100", id: counted } : { value: "1", id: counted });

const GRAMS: Partial<Record<AmountUnit | string, number>> = { mg: 0.001, kg: 1000 };

/** The typed weight of one unit in g (or ml); null when empty. */
export function weightOf(amount: TypedAmount): number | null {
  const value = amount.value.trim() === "" ? 0 : Number(amount.value) * (GRAMS[amount.id] ?? 1);
  return value > 0 ? Number(value.toPrecision(10)) : null;
}

export function CountedBy({ label, value, onChange }: { label: string; value: Counted; onChange: (value: Counted) => void }) {
  const t = useTranslations("nutrition");
  return <PillChoice label={label} value={value} options={COUNTED.map((option) => ({ value: option, label: t(`units.option.${option}`) }))} onChange={onChange} />;
}

export function WeightPerUnit({ counted, amount, onChange }: { counted: Counted; amount: TypedAmount; onChange: (amount: TypedAmount) => void }) {
  const t = useTranslations("nutrition");
  const weighed = counted === "g" || counted === "ml";
  return <AmountField label={t("weightPerUnit.label")} options={measureOptions(counted === "ml" ? "ml" : "g")} amount={amount} onChange={onChange} required={false} hint={weighed ? t("weightPerUnit.hintWeighed") : t("weightPerUnit.hint")} />;
}
