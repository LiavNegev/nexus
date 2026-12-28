"use client";

import { scaleNutrients } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { MealSlot } from "@panel/db/schema";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, toLog, type TypedAmount } from "./amounts";
import { useBaseFoods } from "./base-food-cache";
import { useLang } from "./format";
import { lacksWeight, MAX_PORTIONS, mealLogBody, type Loggable } from "./loggable";
import { BaseBadges, BaseSource, ErrorText, FoodDetail, MealBadges, MealDetail, MealSelect, OffAttribution, SheetForm, SheetHeader, Totals } from "./parts";
import { useSubmit, type Nutrition } from "./use-nutrition";

/**
 * How much of a food, meal or recipe, in any unit it can be counted in, with its values following live.
 * The same screen shows a food of My foods; `footer` and `more` are what can be done with it there.
 */
export function LogStep({
  nutrition,
  food,
  meal: initialMeal,
  mealLabel,
  titleId,
  onBack,
  onClose,
  onDone,
  onOpenMeal,
  footer,
  more,
}: {
  nutrition: Nutrition;
  food: Loggable;
  meal: MealSlot;
  mealLabel?: string;
  titleId: string;
  onBack?: () => void;
  onClose: () => void;
  onDone: (meal: MealSlot) => void;
  /** Shows the ingredients of a saved meal or recipe. */
  onOpenMeal?: () => void;
  footer?: ReactNode;
  more?: ReactNode;
}) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const [typed, setAmount] = useState<TypedAmount | null>(null);
  const amount = typed ?? food.start;
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const { busy, error, run } = useSubmit(() => onDone(meal));
  const log = toLog(food, amount.value, chosenOption(food.options, amount.id));
  const saved = food.meal;
  const tooMany = saved !== null && log?.unit === "unit" && log.amount > MAX_PORTIONS;
  const typedOnce = !food.foodId && !food.baseFoodId && !food.builtinKey && !saved;

  const submit = () => {
    if (!log || tooMany) return;
    if (saved) return void run(nutrition.mutate("POST", `/meals/${saved.id}/log`, { day: nutrition.day, meal, ...mealLogBody(log) }));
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
    <>
      <SheetHeader key={food.name} titleId={titleId} title={food.name} emoji={food.emoji} onBack={onBack} onClose={onClose} />
      <SheetForm
        onSubmit={submit}
        summary={
          <div className="flex flex-col gap-2">
            <Totals totals={log && scaleNutrients(log.per, log.unit, log.amount)} />
            <div className="flex flex-col gap-1 px-1 text-xs text-muted">
              {saved ? <MealDetail meal={saved} /> : <FoodDetail food={food} brand={food.base?.brand} />}
              <span className="flex flex-wrap gap-1 empty:hidden">{saved ? <MealBadges meal={saved} /> : food.base && <BaseBadges food={food.base} lang={lang} />}</span>
            </div>
          </div>
        }
        footer={
          <>
            {footer}
            <Button type="submit" className="h-12 min-w-0 flex-1" disabled={busy || !log || tooMany}>
              {t("addTo", { meal: t(`meals.${meal}`) })}
            </Button>
          </>
        }
      >
        <AmountField
          large
          label={t("amount")}
          options={food.options}
          amount={amount}
          onChange={setAmount}
          unitWeight={food.unitWeight}
          usual={food.start}
          hint={saved && !saved.per100 ? t("saved.noWeight") : food.foodId && lacksWeight(food) ? t("addWeightHint") : null}
          quickExtra={saved && saved.portions !== 1 && <WholeMeal meal={saved} chosen={amount.id === "serving" && Number(amount.value) === saved.portions} onChoose={() => setAmount({ value: String(saved.portions), id: "serving" })} />}
        />
        <MealSelect label={mealLabel} value={meal} onChange={setMeal} />
        {typedOnce && <SaveToMine checked={saveFood} onChange={setSaveFood} />}
        {onOpenMeal && saved && (
          <Button type="button" variant="outline" className="h-11 shrink-0" onClick={onOpenMeal}>
            {saved.kind === "recipe" ? t("saved.showRecipe") : t("saved.showMeal")}
          </Button>
        )}
        {food.base && <BaseSource food={food.base} />}
        {saved && <MealAttribution nutrition={nutrition} meal={saved} />}
        <ErrorText error={error} />
        {more}
      </SheetForm>
    </>
  );
}

function WholeMeal({ meal, chosen, onChoose }: { meal: SavedMealView; chosen: boolean; onChoose: () => void }) {
  const t = useTranslations("nutrition");
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={chosen ? "h-11 cursor-pointer glow rounded-lg border border-accent bg-accent-soft font-medium text-accent-soft-fg" : "h-11 cursor-pointer glow rounded-lg border border-border bg-surface font-medium hover:bg-surface-2"}
    >
      {t(meal.kind === "recipe" ? "facts.wholeRecipe" : "facts.wholeMeal")} · {t("units.count_serving", { count: meal.portions })}
    </button>
  );
}

/** Open Food Facts must be named also where its values are inside a meal. */
export function MealAttribution({ nutrition, meal }: { nutrition: Nutrition; meal: SavedMealView }) {
  const bases = useBaseFoods(meal.items.map((item) => item.baseFoodId), nutrition.instanceId);
  return [...bases.values()].some((food) => food.source === "off") ? <OffAttribution /> : null;
}

export function SaveToMine({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useTranslations("nutrition");
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-5 accent-[var(--accent)]" />
      {t("saveToMine")}
    </label>
  );
}
