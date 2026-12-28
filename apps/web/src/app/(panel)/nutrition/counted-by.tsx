"use client";

import { UNIT_KINDS, type AmountUnit, type Nutrients } from "@panel/core/nutrition";
import type { FoodUnit, UnitKind } from "@panel/db/schema";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { measureOptions, switchBasis, type Basis, type Countable, type TypedAmount } from "./amounts";
import { Modal, NutrientFields, nutrientsOf, PillChoice, type NutrientText } from "./parts";

const GRAMS: Partial<Record<AmountUnit | string, number>> = { mg: 0.001, kg: 1000 };

/** The typed weight of one unit in g (or ml); null when empty. */
export function weightOf(amount: TypedAmount): number | null {
  const value = amount.value.trim() === "" ? 0 : Number(amount.value) * (GRAMS[amount.id] ?? 1);
  return value > 0 ? Number(value.toPrecision(10)) : null;
}

/** The server's limit for the weight of one unit. */
const MAX_WEIGHT = 20_000;

const KEYS = ["calories", "protein", "carbs", "fat"] as const;
const EMPTY: NutrientText = { calories: "", protein: "", carbs: "", fat: "" };
const neat = (value: number) => String(Math.round(value * 100) / 100);

/** What is in the fields, empty ones as 0; null while all are empty or one is not a number. */
const filled = (text: NutrientText) => (KEYS.every((key) => text[key].trim() === "") ? null : nutrientsOf({ ...text, calories: text.calories.trim() || "0" }));

/**
 * A food's values and what they are for (100 g, 100 ml or one unit), as typed. The numbers on screen are
 * rounded; the exact ones are sent unless someone changes them.
 */
export function useFoodValues(initial: (Countable & Nutrients) | null) {
  const [unit, setUnit] = useState<FoodUnit>(initial?.unit ?? "g");
  /** What one unit is, also for foods by weight that can be counted too. */
  const [piece, setPiece] = useState<UnitKind>(initial?.unitKind ?? "unit");
  const [unitLabel, setUnitLabel] = useState(initial?.unitLabel ?? "");
  const [weight, setWeight] = useState<TypedAmount>({ value: initial?.unitWeight ? String(initial.unitWeight) : "", id: initial?.unit === "ml" ? "ml" : "g" });
  const [exact, setExact] = useState<Nutrients | null>(initial && { calories: initial.calories, protein: initial.protein, carbs: initial.carbs, fat: initial.fat });
  const [text, setText] = useState<NutrientText>(() => (exact ? { calories: neat(exact.calories), protein: neat(exact.protein), carbs: neat(exact.carbs), fat: neat(exact.fat) } : EMPTY));
  const [before, setBefore] = useState<Basis | null>(null);
  /** The basis waiting for the weight of one unit. */
  const [asking, setAsking] = useState<FoodUnit | null>(null);

  const unitWeight = weightOf(weight);
  const typed = nutrientsOf(text);
  // Foods from before kinds existed have none; only a choice made here gives them one.
  const kind = initial && piece === (initial.unitKind ?? "unit") ? initial.unitKind : piece;

  const switchTo = (to: FoodUnit, known = unitWeight) => {
    const now: Basis = { unit, per: exact ?? filled(text), unitWeight: known };
    const next = switchBasis(now, to, before);
    if (next === "needs_weight") return setAsking(to);
    setAsking(null);
    if (next && next !== now.per) {
      const shown = (key: keyof Nutrients) => (text[key].trim() === "" ? "" : neat(next[key]));
      setText({ calories: shown("calories"), protein: shown("protein"), carbs: shown("carbs"), fat: shown("fat") });
      setExact(next);
      setBefore(now);
    }
    // A weight in ml belongs to foods in ml, one in grams to all the others.
    const id = to === "ml" ? "ml" : "g";
    if (known !== unitWeight || id !== weight.id) setWeight({ value: known ? String(known) : weight.value, id });
    setUnit(to);
  };

  return {
    unit,
    unitKind: unit === "unit" || unitWeight ? kind : null,
    unitLabel: unit === "unit" && piece === "unit" ? unitLabel.trim() || null : null,
    unitWeight,
    /** Null while the calories are missing or a number is impossible. */
    per: typed && (exact ?? typed),
    badWeight: weight.value.trim() !== "" && (!unitWeight || unitWeight > MAX_WEIGHT),
    fields: {
      text,
      setText: (next: NutrientText) => {
        setText(next);
        setExact(null);
        setBefore(null);
      },
      piece,
      setPiece,
      label: unitLabel,
      setLabel: setUnitLabel,
      weight,
      setWeight,
      asking,
      cancelAsking: () => setAsking(null),
      switchTo,
    },
  };
}

export type FoodValuesState = ReturnType<typeof useFoodValues>;

/** The four numbers, per 100 g unless switched to per unit, and what one unit is and weighs. Goes with WeightPrompt. */
export function FoodValues({ state }: { state: FoodValuesState }) {
  const t = useTranslations("nutrition");
  const { unit, unitWeight, fields } = state;
  const counted = unit === "unit";
  return (
    <>
      <PillChoice label={t("valuesPer")} value={unit} options={(["g", "ml", "unit"] as const).map((option) => ({ value: option, label: t(`units.option.${option}`) }))} onChange={(next) => fields.switchTo(next)} />
      <NutrientFields values={fields.text} onChange={fields.setText} />
      {(counted || unitWeight) && <PillChoice label={t("weightPerUnit.piece")} value={fields.piece} options={UNIT_KINDS.map((kind) => ({ value: kind, label: t(`units.option.${kind}`) }))} onChange={fields.setPiece} />}
      {counted && fields.piece === "unit" && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("foods.unitLabel")}
          <Input value={fields.label} onChange={(event) => fields.setLabel(event.target.value)} maxLength={30} placeholder={t("foods.unitLabelPlaceholder")} className="h-11" />
        </label>
      )}
      <AmountField label={t("weightPerUnit.label")} options={measureOptions(unit === "ml" ? "ml" : "g")} amount={fields.weight} onChange={fields.setWeight} required={false} hint={counted ? t("weightPerUnit.hint") : t("weightPerUnit.hintWeighed")} />
    </>
  );
}

/** Asks what one unit weighs when a switch needs it. Outside the food's own form: a form cannot hold another one. */
export function WeightPrompt({ state }: { state: FoodValuesState }) {
  const { fields } = state;
  return fields.asking ? <WeightDialog state={state} to={fields.asking} /> : null;
}

function WeightDialog({ state, to }: { state: FoodValuesState; to: FoodUnit }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const [value, setValue] = useState("");
  const measure = to === "ml" || state.unit === "ml" ? "ml" : "g";
  const weight = weightOf({ value, id: measure });
  const valid = weight !== null && weight <= MAX_WEIGHT;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) state.fields.switchTo(to, weight);
  };
  return (
    <Modal labelledBy={titleId} onClose={state.fields.cancelAsking} className="w-[min(88vw,22rem)] p-5">
      <form method="post" onSubmit={submit} className="flex flex-col gap-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("weightPerUnit.ask")}
        </h2>
        <p className="text-sm text-muted">{t("weightPerUnit.askText")}</p>
        <label className="flex items-center gap-2 text-sm font-medium">
          <span className="sr-only">{t("weightPerUnit.ask")}</span>
          <Input data-first-focus type="number" inputMode="decimal" min="0" max={MAX_WEIGHT} step="any" required value={value} onChange={(event) => setValue(event.target.value)} dir="ltr" className="h-11" />
          {t(`units.pick.${measure}`)}
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={state.fields.cancelAsking}>
            {t("cancel")}
          </Button>
          <Button type="submit" className="h-11" disabled={!valid}>
            {t("weightPerUnit.convert")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
