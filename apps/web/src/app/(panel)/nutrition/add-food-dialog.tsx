"use client";

import { scaleNutrients } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { MealSlot } from "@panel/db/schema";
import { PencilLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, inFoodUnit, optionsFor, toLog, type TypedAmount } from "./amounts";
import { countedAs, CountedBy, type Counted, usualFor, WeightPerUnit, weightOf } from "./counted-by";
import { FoodPicker } from "./food-picker";
import { useLang, useNumber } from "./format";
import { lacksWeight, type Loggable } from "./loggable";
import { BackButton, BaseBadges, BaseSource, ErrorText, FoodDetail, MealDetail, MealSelect, Modal, NutrientFields, nutrientsOf, Totals, type NutrientText } from "./parts";
import { useFoodSearch } from "./use-food-search";
import type { MutationError, Nutrition } from "./use-nutrition";

type Step = { kind: "search" } | { kind: "food"; food: Loggable } | { kind: "meal"; meal: SavedMealView } | { kind: "manual" };

export function AddFoodDialog({ nutrition, meal, onClose }: { nutrition: Nutrition; meal: MealSlot; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const [step, setStep] = useState<Step>({ kind: "search" });
  // Kept here, so going back from a food shows the same results.
  const search = useFoodSearch(nutrition.instanceId);
  const { busy, error, run } = useSubmit(onClose);
  const { loadMeals } = nutrition;
  useEffect(() => {
    void loadMeals();
  }, [loadMeals]);
  const back = () => setStep({ kind: "search" });

  return (
    <Modal labelledBy={titleId} onClose={onClose} className="flex max-h-[min(90dvh,44rem)] w-[min(94vw,28rem)] flex-col p-0">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {t("addTo", { meal: t(`meals.${meal}`) })}
        </h2>
        <Button variant="ghost" className="h-8 px-2" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
      {step.kind === "food" ? (
        <AmountStep nutrition={nutrition} food={step.food} meal={meal} onBack={back} onDone={onClose} />
      ) : step.kind === "meal" ? (
        <SavedMealStep nutrition={nutrition} saved={step.meal} meal={meal} onBack={back} onDone={onClose} />
      ) : step.kind === "manual" ? (
        <ManualStep nutrition={nutrition} meal={meal} initialName={search.query} onBack={back} onDone={onClose} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
          <FoodPicker
            nutrition={nutrition}
            search={search}
            busy={busy}
            onPick={(food) => setStep({ kind: "food", food })}
            onMeal={(saved) => setStep({ kind: "meal", meal: saved })}
            onLogMeal={(saved) => void run(nutrition.mutate("POST", `/meals/${saved.id}/log`, { day: nutrition.day, meal, portions: 1 }))}
          />
          <ErrorText error={error} />
          <Button variant="outline" className="shrink-0" onClick={() => setStep({ kind: "manual" })}>
            <PencilLine aria-hidden className="size-4" />
            {t("manual")}
          </Button>
        </div>
      )}
    </Modal>
  );
}

function useSubmit(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const run = async (request: Promise<MutationError | null>) => {
    setBusy(true);
    const result = await request;
    setBusy(false);
    if (result) setError(result);
    else onDone();
  };
  return { busy, error, run };
}

function StepHeading({ emoji, name, children }: { emoji: string | null; name: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="emoji text-3xl" aria-hidden>
        {emoji ?? "🍽️"}
      </span>
      <div className="min-w-0">
        <div className="line-clamp-2 text-lg font-semibold wrap-anywhere" title={name}>
          <bdi>{name}</bdi>
        </div>
        <div className="text-xs text-muted">{children}</div>
      </div>
    </div>
  );
}

const FORM = "flex min-h-0 flex-col gap-4 overflow-y-auto p-5";

/** How much of a food, in any unit it can be counted in, with a live preview. */
function AmountStep({ nutrition, food, meal: initialMeal, onBack, onDone }: { nutrition: Nutrition; food: Loggable; meal: MealSlot; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const [amount, setAmount] = useState<TypedAmount>(food.start);
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const { busy, error, run } = useSubmit(onDone);
  const log = toLog(food, amount.value, chosenOption(food.options, amount.id));
  const typedOnce = !food.foodId && !food.baseFoodId && !food.builtinKey;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!log) return;
    void run(
      nutrition.mutate("POST", "/entries", {
        day: nutrition.day,
        meal,
        name: food.name,
        emoji: food.emoji,
        amount: log.amount,
        unit: log.unit,
        unitLabel: log.unitLabel,
        unitKind: log.unitKind,
        per: log.per,
        foodId: food.foodId,
        baseFoodId: food.baseFoodId,
        servingKey: log.servingKey,
        builtinKey: food.builtinKey,
        saveFood: typedOnce && saveFood,
      }),
    );
  };

  return (
    <form method="post" onSubmit={submit} className={FORM}>
      <BackButton onClick={onBack} label={t("backToSearch")} />
      <StepHeading emoji={food.emoji} name={food.name}>
        <FoodDetail food={food} brand={food.base?.brand} />
        {food.base && (
          <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
            <BaseBadges food={food.base} lang={lang} />
          </span>
        )}
      </StepHeading>
      <AmountField label={t("amount")} options={food.options} amount={amount} onChange={setAmount} unitWeight={food.unitWeight} usual={food.start} autoFocus hint={food.foodId && lacksWeight(food) ? t("addWeightHint") : null} />
      <Totals totals={log && scaleNutrients(log.per, log.unit, log.amount)} />
      <MealSelect value={meal} onChange={setMeal} />
      {typedOnce && <SaveToMine checked={saveFood} onChange={setSaveFood} />}
      {food.base && <BaseSource food={food.base} />}
      <ErrorText error={error} />
      <Button type="submit" className="shrink-0" disabled={busy || !log}>
        {t("addTo", { meal: t(`meals.${meal}`) })}
      </Button>
    </form>
  );
}

function SaveToMine({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useTranslations("nutrition");
  return (
    <label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 accent-[var(--accent)]" />
      {t("saveToMine")}
    </label>
  );
}

/** How many portions of a saved meal. */
function SavedMealStep({ nutrition, saved, meal: initialMeal, onBack, onDone }: { nutrition: Nutrition; saved: SavedMealView; meal: MealSlot; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const [portions, setPortions] = useState("1");
  const [meal, setMeal] = useState(initialMeal);
  const { busy, error, run } = useSubmit(onDone);
  const value = Number(portions);
  const valid = value > 0 && value <= 1000;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) void run(nutrition.mutate("POST", `/meals/${saved.id}/log`, { day: nutrition.day, meal, portions: value }));
  };
  return (
    <form method="post" onSubmit={submit} className={FORM}>
      <BackButton onClick={onBack} label={t("backToSearch")} />
      <StepHeading emoji={saved.emoji} name={saved.name}>
        <MealDetail meal={saved} />
      </StepHeading>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("saved.howMany")}
        <Input type="number" inputMode="decimal" min="0" max="1000" step="any" required autoFocus value={portions} onChange={(event) => setPortions(event.target.value)} dir="ltr" />
        {saved.portionGrams !== null && <span className="text-xs font-normal text-muted">{t("saved.portionWeight", { value: number(saved.portionGrams) })}</span>}
      </label>
      <Totals totals={valid ? scaleNutrients(saved.totals, "unit", value / saved.portions) : null} />
      <MealSelect value={meal} onChange={setMeal} />
      <ErrorText error={error} />
      <Button type="submit" className="shrink-0" disabled={busy || !valid}>
        {t("addTo", { meal: t(`meals.${meal}`) })}
      </Button>
    </form>
  );
}

function ManualStep({ nutrition, meal: initialMeal, initialName, onBack, onDone }: { nutrition: Nutrition; meal: MealSlot; initialName: string; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("nutrition");
  const [name, setName] = useState(initialName);
  const [counted, setCounted] = useState<Counted>("serving");
  const [weight, setWeight] = useState<TypedAmount>({ value: "", id: "g" });
  const [amount, setAmount] = useState<TypedAmount>(usualFor("serving"));
  const [values, setValues] = useState<NutrientText>({ calories: "", protein: "", carbs: "", fat: "" });
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const { busy, error, run } = useSubmit(onDone);

  const per = nutrientsOf(values);
  const isCount = counted !== "g" && counted !== "ml";
  const unitWeight = isCount ? weightOf(weight) : null;
  const food = { ...countedAs(counted), unitLabel: null, unitWeight };
  const options = optionsFor(food);
  const option = chosenOption(options, amount.id);
  const log = per && toLog({ ...food, per }, amount.value, option);
  const valid = name.trim().length > 0 && log;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !per) return;
    // A food to keep is saved the way its values were typed; "60 g" of it is then sent as 2 slices.
    const inBasis = saveFood ? inFoodUnit(amount.value, option, food.unit, unitWeight) : null;
    const sent = inBasis ? { amount: inBasis, unit: food.unit, unitKind: food.unitKind, per } : { amount: log.amount, unit: log.unit, unitKind: log.unitKind, per: log.per };
    void run(nutrition.mutate("POST", "/entries", { day: nutrition.day, meal, name: name.trim(), emoji: guessItemEmoji(name), ...sent, unitWeight, saveFood }));
  };

  return (
    <form method="post" onSubmit={submit} className={FORM}>
      <BackButton onClick={onBack} label={t("backToSearch")} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("foodName")}
        <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} autoFocus />
      </label>
      <CountedBy
        label={t("countedBy")}
        value={counted}
        onChange={(next) => {
          setCounted(next);
          setAmount(usualFor(next));
        }}
      />
      <NutrientFields values={values} onChange={setValues} />
      {isCount && <WeightPerUnit counted={counted} amount={weight} onChange={setWeight} />}
      <AmountField label={t("amount")} options={options} amount={amount} onChange={setAmount} unitWeight={unitWeight} />
      <Totals totals={log && scaleNutrients(log.per, log.unit, log.amount)} />
      <MealSelect value={meal} onChange={setMeal} />
      <SaveToMine checked={saveFood} onChange={setSaveFood} />
      <ErrorText error={error} />
      <Button type="submit" className="shrink-0" disabled={busy || !valid}>
        {t("addTo", { meal: t(`meals.${meal}`) })}
      </Button>
    </form>
  );
}
