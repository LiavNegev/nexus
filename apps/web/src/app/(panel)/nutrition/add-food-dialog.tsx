"use client";

import { scaleNutrients } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { MealSlot } from "@panel/db/schema";
import { Zap } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, inFoodUnit, keepAmount, optionsFor, toLog, type TypedAmount } from "./amounts";
import { FoodValues, useFoodValues, WeightPrompt } from "./counted-by";
import { FoodPicker } from "./food-picker";
import { LogStep, SaveToMine } from "./log-step";
import { fromMeal, type Loggable } from "./loggable";
import { MealSheet } from "./meal-view";
import { ErrorText, MealSelect, Modal, NutrientFields, nutrientsOf, SHEET, SheetForm, SheetHeader, Totals, type NutrientText } from "./parts";
import { useFoodSearch } from "./use-food-search";
import { useSubmit, type Nutrition } from "./use-nutrition";

type Step = { kind: "search" } | { kind: "food"; food: Loggable } | { kind: "meal"; food: Loggable; meal: SavedMealView } | { kind: "quick" } | { kind: "manual"; name: string };

export function AddFoodDialog({ nutrition, meal, onClose }: { nutrition: Nutrition; meal: MealSlot; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const [step, setStep] = useState<Step>({ kind: "search" });
  // Kept here, so going back from a food shows the same results.
  const search = useFoodSearch(nutrition.instanceId, true);
  const { busy, error, run } = useSubmit(onClose);
  const { loadMeals } = nutrition;
  useEffect(() => {
    void loadMeals();
  }, [loadMeals]);
  const back = () => setStep({ kind: "search" });
  const shared = { nutrition, meal, titleId, onClose, onDone: onClose };

  return (
    <Modal labelledBy={titleId} onClose={onClose} className={SHEET}>
      {step.kind === "food" ? (
        <LogStep {...shared} food={step.food} onBack={back} onOpenMeal={step.food.meal ? () => setStep({ kind: "meal", food: step.food, meal: step.food.meal! }) : undefined} />
      ) : step.kind === "meal" ? (
        <MealSheet
          nutrition={nutrition}
          meal={step.meal}
          titleId={titleId}
          onBack={() => setStep({ kind: "food", food: step.food })}
          onClose={onClose}
          onSubmit={() => setStep({ kind: "food", food: step.food })}
          footer={
            <Button type="submit" className="h-12 flex-1">
              {t("chooseAmount")}
            </Button>
          }
        />
      ) : step.kind === "quick" ? (
        <QuickStep {...shared} initialName={search.query} onBack={back} onManual={(name) => setStep({ kind: "manual", name })} />
      ) : step.kind === "manual" ? (
        <ManualStep {...shared} initialName={step.name} onBack={back} />
      ) : (
        <>
          <SheetHeader titleId={titleId} title={t("addTo", { meal: t(`meals.${meal}`) })} onClose={onClose} />
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <FoodPicker
              nutrition={nutrition}
              search={search}
              slot={meal}
              busy={busy}
              onPick={(food) => setStep({ kind: "food", food })}
              onMeal={(saved) => setStep({ kind: "food", food: fromMeal(saved) })}
              onLogMeal={(saved) => void run(nutrition.mutate("POST", `/meals/${saved.id}/log`, { day: nutrition.day, meal, portions: saved.portions }))}
            />
            <ErrorText error={error} />
            <Button variant="outline" className="h-11 shrink-0" onClick={() => setStep({ kind: "quick" })}>
              <Zap aria-hidden className="size-4" />
              {t("quick.title")}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

interface StepProps {
  nutrition: Nutrition;
  meal: MealSlot;
  titleId: string;
  initialName: string;
  onBack: () => void;
  onClose: () => void;
  onDone: () => void;
}

function NameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations("nutrition");
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {t("foodName")}
      <Input value={value} onChange={(event) => onChange(event.target.value)} required maxLength={200} autoFocus dir="auto" className="h-11" />
    </label>
  );
}

/** Something eaten once: its totals as they are, kept in the log only. */
function QuickStep({ nutrition, meal: initialMeal, titleId, initialName, onBack, onClose, onDone, onManual }: StepProps & { onManual: (name: string) => void }) {
  const t = useTranslations("nutrition");
  const [name, setName] = useState(initialName);
  const [values, setValues] = useState<NutrientText>({ calories: "", protein: "", carbs: "", fat: "" });
  const [meal, setMeal] = useState(initialMeal);
  const { busy, error, run } = useSubmit(onDone);
  const per = nutrientsOf(values);
  const valid = name.trim().length > 0 && per !== null;
  const submit = () => {
    if (valid) void run(nutrition.mutate("POST", "/entries", { day: nutrition.day, meal, name: name.trim(), emoji: guessItemEmoji(name), amount: 1, unit: "unit", per }));
  };
  return (
    <>
      <SheetHeader key="quick" titleId={titleId} title={t("quick.title")} onBack={onBack} backLabel={t("backToSearch")} onClose={onClose} />
      <SheetForm
        onSubmit={submit}
        footer={
          <Button type="submit" className="h-12 flex-1" disabled={busy || !valid}>
            {t("addTo", { meal: t(`meals.${meal}`) })}
          </Button>
        }
      >
        <p className="text-sm text-muted">{t("quick.hint")}</p>
        <NameField value={name} onChange={setName} />
        <NutrientFields values={values} onChange={setValues} />
        <MealSelect value={meal} onChange={setMeal} />
        <ErrorText error={error} />
        <button type="button" className="min-h-11 cursor-pointer self-start text-start text-sm font-medium text-muted underline underline-offset-4 hover:text-text" onClick={() => onManual(name)}>
          {t("quick.toManual")}
        </button>
      </SheetForm>
    </>
  );
}

/** A food typed with its values per 100 g or per unit, and how much of it was eaten. */
function ManualStep({ nutrition, meal: initialMeal, titleId, initialName, onBack, onClose, onDone }: StepProps) {
  const t = useTranslations("nutrition");
  const [name, setName] = useState(initialName);
  const food = useFoodValues(null);
  const [typed, setAmount] = useState<TypedAmount | null>(null);
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const { busy, error, run } = useSubmit(onDone);

  const { unit, unitKind, unitLabel, unitWeight, per } = food;
  const options = optionsFor(food);
  const amount = keepAmount(typed, options, food);
  const option = chosenOption(options, amount.id);
  const log = per && toLog({ unit, unitWeight, per }, amount.value, option);
  const valid = name.trim().length > 0 && log && !food.badWeight;

  const submit = () => {
    if (!valid || !per) return;
    // A food to keep is saved the way its values were typed; "60 g" of it is then sent as 2 slices.
    const inBasis = saveFood ? inFoodUnit(amount.value, option, unit, unitWeight) : null;
    const sent = inBasis ? { amount: inBasis, unit, unitKind, unitLabel, per } : { amount: log.amount, unit: log.unit, unitKind: log.unitKind, unitLabel: log.unitLabel, per: log.per };
    void run(nutrition.mutate("POST", "/entries", { day: nutrition.day, meal, name: name.trim(), emoji: guessItemEmoji(name), ...sent, unitWeight, saveFood }));
  };

  return (
    <>
      <SheetHeader key="manual" titleId={titleId} title={t("manual")} onBack={onBack} backLabel={t("backToSearch")} onClose={onClose} />
      <SheetForm
        onSubmit={submit}
        summary={<Totals totals={log && scaleNutrients(log.per, log.unit, log.amount)} />}
        footer={
          <Button type="submit" className="h-12 flex-1" disabled={busy || !valid}>
            {t("addTo", { meal: t(`meals.${meal}`) })}
          </Button>
        }
      >
        <NameField value={name} onChange={setName} />
        <FoodValues state={food} />
        <AmountField label={t("amount")} options={options} amount={amount} onChange={setAmount} unitWeight={unitWeight} />
        <MealSelect value={meal} onChange={setMeal} />
        <SaveToMine checked={saveFood} onChange={setSaveFood} />
        <ErrorText error={error} />
      </SheetForm>
      <WeightPrompt state={food} />
    </>
  );
}
