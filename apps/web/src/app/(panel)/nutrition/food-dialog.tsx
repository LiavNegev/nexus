"use client";

import { cleanBarcode, perInUnit, UNIT_KINDS, type Nutrients } from "@panel/core/nutrition";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { UnitKind } from "@panel/db/schema";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { EmojiPicker } from "@/components/emoji";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, inFoodUnit, MAX_AMOUNT, optionsFor, startAmount, type TypedAmount } from "./amounts";
import { countedAs, CountedBy, countedOf, usualFor, WeightPerUnit, weightOf, type Counted } from "./counted-by";
import type { Loggable } from "./loggable";
import { ErrorText, Modal, NutrientFields, nutrientsOf, PillChoice, type NutrientText } from "./parts";
import type { MutationError, Nutrition } from "./use-nutrition";

/** What the form starts with; everything of a saved food but its id. */
export type FoodDraft = Omit<FoodView, "id">;

/** A copy of a shared food to change freely. Its package serving, when it has one, comes along. */
export function draftFromBase(food: BaseFoodView, lang: "he" | "en"): FoodDraft {
  const [name, altName] = lang === "en" ? [food.nameEn, food.nameHe] : [food.nameHe, food.nameEn];
  const serving = food.servings.find((item) => (UNIT_KINDS as readonly string[]).includes(item.key));
  return {
    ...food.per100,
    name: name || altName,
    altName: name && altName !== name ? altName : null,
    emoji: food.emoji,
    unit: "g",
    unitLabel: null,
    unitKind: (serving?.key as UnitKind | undefined) ?? null,
    unitWeight: serving?.grams ?? null,
    serving: 100,
    favorite: false,
    barcode: food.barcode,
  };
}

export function draftFromTyped(food: Loggable, amount: number): FoodDraft {
  return { ...food.per, name: food.name, altName: null, emoji: food.emoji, unit: food.unit, unitLabel: food.unitLabel, unitKind: food.unitKind, unitWeight: food.unitWeight, serving: amount, favorite: false, barcode: null };
}

const neat = (value: number) => String(Math.round(value * 100) / 100);
const textOf = (n: Nutrients): NutrientText => ({ calories: neat(n.calories), protein: neat(n.protein), carbs: neat(n.carbs), fat: neat(n.fat) });

/** Creates a food (optionally from a draft) or edits a saved one. */
export function FoodDialog({ nutrition, food, draft, onClose }: { nutrition: Nutrition; food: FoodView | null; draft?: FoodDraft; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const initial = food ?? draft ?? null;
  const [name, setName] = useState(initial?.name ?? "");
  const [altName, setAltName] = useState(initial?.altName ?? "");
  const [barcode, setBarcode] = useState(initial?.barcode ?? "");
  const [emoji, setEmoji] = useState<string | null>(initial?.emoji ?? null);
  const [counted, setCounted] = useState<Counted>(initial ? countedOf(initial) : "g");
  const [unitLabel, setUnitLabel] = useState(initial?.unitLabel ?? "");
  /** For foods by weight: what the optional single piece is. */
  const [piece, setPiece] = useState<UnitKind>(initial?.unitKind ?? "unit");
  const [weight, setWeight] = useState<TypedAmount>({ value: initial?.unitWeight ? String(initial.unitWeight) : "", id: initial?.unit === "ml" ? "ml" : "g" });
  const [usual, setUsual] = useState<TypedAmount>(() => (initial ? startAmount(initial.serving, initial.unit, optionsFor(initial)) : usualFor("g")));
  // Shown rounded, but sent exactly as they were unless someone changes them.
  const [values, setValues] = useState<NutrientText>(() => (initial ? textOf(initial) : { calories: "", protein: "", carbs: "", fat: "" }));
  const [untouched, setUntouched] = useState<Nutrients | null>(initial);
  const [favorite, setFavorite] = useState(initial?.favorite ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);

  const weighed = counted === "g" || counted === "ml";
  const unitWeight = weightOf(weight);
  const basis = countedAs(counted);
  const countable = { unit: basis.unit, unitKind: weighed ? (unitWeight ? piece : null) : basis.unitKind, unitLabel: counted === "unit" ? unitLabel.trim() || null : null, unitWeight };
  const options = optionsFor(countable);
  const option = chosenOption(options, usual.id);
  const serving = inFoodUnit(usual.value, option, basis.unit, unitWeight);
  const typed = nutrientsOf(values);
  const per = typed && (untouched ?? typed);
  const badBarcode = barcode.trim() !== "" && !cleanBarcode(barcode);
  const badWeight = weight.value.trim() !== "" && (!unitWeight || unitWeight > 20_000);
  const valid = name.trim().length > 0 && per && serving && serving <= MAX_AMOUNT && !badBarcode && !badWeight;

  // Another basis: with a known weight the values follow (100 g -> a slice of 30 g), else they stay as typed.
  const changeCounted = (next: Counted) => {
    const target = countedAs(next);
    const converted = target.unit !== basis.unit && per ? perInUnit(per, basis.unit, unitWeight, target.unit) : null;
    if (converted) {
      setValues(textOf(converted));
      setUntouched(converted);
    }
    if (next !== "g" && next !== "ml") setPiece(next);
    // A weight in ml belongs to foods in ml, one in grams to all the others.
    setWeight({ value: weight.value === "" ? "" : String(unitWeight ?? weight.value), id: next === "ml" ? "ml" : "g" });
    setUsual(usualFor(next));
    setCounted(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    const body = {
      name: name.trim(),
      altName: altName.trim() || null,
      barcode: barcode.trim() || null,
      emoji: emoji ?? guessItemEmoji(name),
      ...countable,
      serving,
      calories: per.calories,
      protein: per.protein,
      carbs: per.carbs,
      fat: per.fat,
      favorite,
    };
    setBusy(true);
    const result = await (food ? nutrition.mutate("PATCH", `/foods/${food.id}`, body) : nutrition.mutate("POST", "/foods", body));
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };

  return (
    <Modal labelledBy={titleId} onClose={onClose} className="max-h-[90dvh] w-[min(94vw,26rem)] overflow-y-auto p-5">
      <h2 id={titleId} className="mb-4 text-lg font-semibold">
        {food ? t("foods.edit") : t("foods.new")}
      </h2>
      <form method="post" onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <span aria-hidden>{t("foods.emoji")}</span>
            <EmojiPicker value={emoji} automatic={guessItemEmoji(name)} label={t("foods.emoji")} onChange={setEmoji} className="size-10 border border-border" />
          </div>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("foodName")}
            <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} dir="auto" />
          </label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("foods.altName")}
          <Input value={altName} onChange={(event) => setAltName(event.target.value)} maxLength={200} dir="auto" />
          <span className="text-xs font-normal text-muted">{t("foods.altNameHint")}</span>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("foods.barcode")}
          <Input value={barcode} onChange={(event) => setBarcode(event.target.value)} inputMode="numeric" autoComplete="off" maxLength={40} aria-invalid={badBarcode} dir="ltr" />
          {badBarcode && (
            <span role="alert" className="text-xs font-normal text-danger">
              {t("foods.barcodeInvalid")}
            </span>
          )}
        </label>
        <CountedBy label={t("foods.countedBy")} value={counted} onChange={changeCounted} />
        {counted === "unit" && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("foods.unitLabel")}
            <Input value={unitLabel} onChange={(event) => setUnitLabel(event.target.value)} maxLength={30} placeholder={t("foods.unitLabelPlaceholder")} />
          </label>
        )}
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">{t("foods.valuesFor", { basis: weighed ? t(`units.per100_${counted}`) : t(`units.per_${counted}`) })}</p>
          <NutrientFields
            values={values}
            onChange={(next) => {
              setValues(next);
              setUntouched(null);
            }}
          />
        </div>
        <WeightPerUnit counted={counted} amount={weight} onChange={setWeight} />
        {weighed && unitWeight && <PillChoice label={t("weightPerUnit.piece")} value={piece} options={UNIT_KINDS.map((kind) => ({ value: kind, label: t(`units.option.${kind}`) }))} onChange={setPiece} />}
        <AmountField label={t("foods.serving")} options={options} amount={usual} onChange={setUsual} unitWeight={unitWeight} />
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-4 accent-[var(--accent)]" />
          {t("foods.favorite")}
        </label>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={busy || !valid}>
            {t("save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
