"use client";

import { cleanBarcode, UNIT_KINDS } from "@panel/core/nutrition";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { UnitKind } from "@panel/db/schema";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { EmojiPicker } from "@/components/emoji";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, inFoodUnit, keepAmount, MAX_AMOUNT, optionsFor, startAmount, type TypedAmount } from "./amounts";
import { FoodValues, useFoodValues, WeightPrompt } from "./counted-by";
import type { Loggable } from "./loggable";
import { ErrorText, Modal, SHEET, SheetForm, SheetHeader } from "./parts";
import { useSubmit, type Nutrition } from "./use-nutrition";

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

/** Creates a food (optionally from a draft) or edits a saved one. */
export function FoodDialog({ nutrition, food, draft, onClose }: { nutrition: Nutrition; food: FoodView | null; draft?: FoodDraft; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const initial = food ?? draft ?? null;
  const [name, setName] = useState(initial?.name ?? "");
  const [altName, setAltName] = useState(initial?.altName ?? "");
  const [barcode, setBarcode] = useState(initial?.barcode ?? "");
  const [emoji, setEmoji] = useState<string | null>(initial?.emoji ?? null);
  const values = useFoodValues(initial);
  const [usual, setUsual] = useState<TypedAmount | null>(() => initial && startAmount(initial.serving, initial.unit, optionsFor(initial)));
  const [favorite, setFavorite] = useState(initial?.favorite ?? false);
  const { busy, error, run } = useSubmit(onClose);

  const { unit, unitKind, unitLabel, unitWeight, per } = values;
  const options = optionsFor(values);
  const amount = keepAmount(usual, options, values);
  const serving = inFoodUnit(amount.value, chosenOption(options, amount.id), unit, unitWeight);
  const badBarcode = barcode.trim() !== "" && !cleanBarcode(barcode);
  const valid = name.trim().length > 0 && per && serving && serving <= MAX_AMOUNT && !badBarcode && !values.badWeight;

  const submit = () => {
    if (!valid) return;
    const body = {
      name: name.trim(),
      altName: altName.trim() || null,
      barcode: barcode.trim() || null,
      emoji: emoji ?? guessItemEmoji(name),
      unit,
      unitKind,
      unitLabel,
      unitWeight,
      serving,
      calories: per.calories,
      protein: per.protein,
      carbs: per.carbs,
      fat: per.fat,
      favorite,
    };
    void run(food ? nutrition.mutate("PATCH", `/foods/${food.id}`, body) : nutrition.mutate("POST", "/foods", body));
  };

  return (
    <Modal labelledBy={titleId} onClose={onClose} className={SHEET}>
      <SheetHeader titleId={titleId} title={food ? t("foods.edit") : t("foods.new")} onClose={onClose} />
      <SheetForm
        onSubmit={submit}
        footer={
          <>
            <Button type="button" variant="outline" className="h-12" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" className="h-12 flex-1" disabled={busy || !valid}>
              {t("save")}
            </Button>
          </>
        }
      >
        <NameAndEmoji label={t("foodName")} name={name} onName={setName} emoji={emoji} onEmoji={setEmoji} />
        <FoodValues state={values} />
        <AmountField label={t("foods.serving")} options={options} amount={amount} onChange={setUsual} unitWeight={unitWeight} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-5 accent-[var(--accent)]" />
          {t("foods.favorite")}
        </label>
        {/* Rarely filled in, so out of the way until asked for. */}
        <details open={Boolean(initial?.altName || initial?.barcode)} className="flex flex-col">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium text-muted hover:text-text">{t("foods.more")}</summary>
          <div className="flex flex-col gap-4 pt-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("foods.altName")}
              <Input value={altName} onChange={(event) => setAltName(event.target.value)} maxLength={200} dir="auto" className="h-11" />
              <span className="text-xs font-normal text-muted">{t("foods.altNameHint")}</span>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("foods.barcode")}
              <Input value={barcode} onChange={(event) => setBarcode(event.target.value)} inputMode="numeric" autoComplete="off" maxLength={40} aria-invalid={badBarcode} dir="ltr" className="h-11" />
              {badBarcode && (
                <span role="alert" className="text-xs font-normal text-danger">
                  {t("foods.barcodeInvalid")}
                </span>
              )}
            </label>
          </div>
        </details>
        <ErrorText error={error} />
      </SheetForm>
      <WeightPrompt state={values} />
    </Modal>
  );
}

export function NameAndEmoji({ label, name, onName, emoji, onEmoji }: { label: string; name: string; onName: (name: string) => void; emoji: string | null; onEmoji: (emoji: string | null) => void }) {
  const t = useTranslations("nutrition");
  return (
    <div className="flex items-end gap-2">
      <EmojiPicker value={emoji} automatic={guessItemEmoji(name)} label={t("foods.emoji")} onChange={onEmoji} className="size-11 shrink-0 border border-border" />
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
        {label}
        <Input value={name} onChange={(event) => onName(event.target.value)} required maxLength={200} dir="auto" className="h-11" />
      </label>
    </div>
  );
}
