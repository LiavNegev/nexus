"use client";

import type { NutritionTodayData } from "@panel/core/spaces/widgets";
import { useLocale, useTranslations } from "next-intl";
import type { WidgetProps } from "./types";
import { ProgressBar, WidgetFrame } from "./widget-frame";

export function NutritionWidget({ title, data, href }: WidgetProps<NutritionTodayData>) {
  const t = useTranslations("widgets.nutrition");
  const locale = useLocale();
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const goal = data.goals?.calories ?? null;
  const pct = goal ? (data.totals.calories / goal) * 100 : null;
  const macros = [
    { key: "protein", value: data.totals.protein, goal: data.goals?.protein ?? null },
    { key: "carbs", value: data.totals.carbs, goal: data.goals?.carbs ?? null },
    { key: "fat", value: data.totals.fat, goal: data.goals?.fat ?? null },
  ] as const;
  return (
    <WidgetFrame title={title} href={href}>
      <div className="flex flex-col gap-2">
        <div>
          <p className="text-xl font-bold font-mono tabular-nums">
            {n.format(Math.round(data.totals.calories))} <span className="text-sm font-normal text-muted">{t("calories")}</span>
          </p>
          {goal ? (
            <>
              <ProgressBar value={pct} className="mt-1" />
              <p className="mt-0.5 text-xs text-muted">{t("ofGoal", { value: n.format(Math.round(data.totals.calories)), goal: n.format(goal) })}</p>
            </>
          ) : (
            <p className="text-xs text-muted">{t("noGoal")}</p>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-xs">
          {macros.map((m) => (
            <div key={m.key}>
              <dt className="text-muted">{t(m.key)}</dt>
              <dd className="font-medium font-mono tabular-nums">{t("grams", { value: n.format(m.value) })}</dd>
            </div>
          ))}
        </dl>
      </div>
    </WidgetFrame>
  );
}
