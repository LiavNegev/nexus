"use client";

import type { SavedMealView } from "@panel/core/nutrition-meals";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { amountText, entryText, useLang } from "./format";
import { MealAttribution } from "./log-step";
import { savedFacts } from "./meal-items";
import { Breakdown, Macros, MealBadges, SheetForm, SheetHeader } from "./parts";
import type { Nutrition } from "./use-nutrition";

/** A whole recipe or saved meal to read: values, ingredients, instructions. The footer's submit button runs `onSubmit`. */
export function MealSheet({ nutrition, meal, titleId, onBack, onClose, onSubmit, footer, more }: { nutrition: Nutrition; meal: SavedMealView; titleId: string; onBack?: () => void; onClose: () => void; onSubmit: () => void; footer: ReactNode; more?: ReactNode }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const recipe = meal.kind === "recipe";
  return (
    <>
      <SheetHeader titleId={titleId} title={meal.name} emoji={meal.emoji} onBack={onBack} onClose={onClose} />
      <SheetForm onSubmit={onSubmit} footer={footer}>
        <div className="flex flex-wrap gap-1">
          <MealBadges meal={meal} />
        </div>
        <Breakdown facts={savedFacts(meal)} recipe={recipe} single={meal.portions === 1} />
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold">{recipe ? t("saved.ingredients") : t("saved.items")}</h3>
          <ul className="divide-y divide-border">
            {meal.items.map((item) => {
              const text = entryText(item, lang);
              return (
                <li key={item.id} className="flex items-center gap-3 py-2">
                  <span className="emoji w-6 shrink-0 text-center text-xl" aria-hidden>
                    {item.emoji ?? "🍽️"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium wrap-anywhere">
                      <bdi>{text.name}</bdi>
                    </span>
                    <span className="flex flex-wrap gap-x-2 text-xs text-muted">
                      <bdi>{amountText(t, item.amount, item.unit, text.unitLabel, item.unitKind)}</bdi>
                      <Macros values={item} />
                    </span>
                  </span>
                  <span className="font-mono text-sm font-medium whitespace-nowrap tabular-nums">{t("kcal", { value: Math.round(item.calories) })}</span>
                </li>
              );
            })}
          </ul>
        </section>
        {meal.instructions && (
          <section className="flex flex-col gap-1">
            <h3 className="font-semibold">{t("saved.instructions")}</h3>
            <p dir="auto" className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
              {meal.instructions}
            </p>
          </section>
        )}
        <MealAttribution nutrition={nutrition} meal={meal} />
        {more}
      </SheetForm>
    </>
  );
}
