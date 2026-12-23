"use client";

import { MEALS, weeklyTotals, type DayTotal } from "@panel/core/nutrition";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo } from "react";
import { BarChart } from "@/components/bar-chart";
import { Card } from "@/components/ui";
import { useDisplayPrefs } from "@/components/display-prefs";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { formatNumericDate } from "@/lib/format";
import { MACROS, useNumber } from "./format";
import { useReport } from "./use-nutrition";

const RANGES = [7, 30, 90] as const;

export function StatsView({ today, instanceId }: { today: string; instanceId: string | null }) {
  const t = useTranslations("nutrition");
  const format = useFormatter();
  const { dateFormat } = useDisplayPrefs();
  const number = useNumber();
  const [range, setRange] = useRemembered<(typeof RANGES)[number]>("nutrition.range", 7, RANGES);
  const { report, error } = useReport(range, instanceId);

  // 90 days of bars would be hairlines: long ranges show the average day of each week.
  const bars = useMemo(() => {
    if (!report) return [];
    const points: DayTotal[] = range === 90 ? weeklyTotals(report.days, today) : report.days;
    return points.map((point) => {
      const date = new Date(`${point.day}T12:00:00Z`);
      return {
        key: point.day,
        label:
          range === 7
            ? format.dateTime(date, { weekday: "short", timeZone: "UTC" })
            : formatNumericDate(date, dateFormat, "none", true),
        title:
          range === 90
            ? t("stats.weekOf", { date: format.dateTime(date, { day: "numeric", month: "long", timeZone: "UTC" }) })
            : format.dateTime(date, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
        values: [point.calories],
      };
    });
  }, [report, range, format, t, today, dateFormat]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex self-start rounded-full border border-border bg-surface p-0.5" role="radiogroup" aria-label={t("stats.range")}>
        {RANGES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={range === value}
            onClick={() => setRange(value)}
            className={cn("cursor-pointer glow rounded-full px-4 py-1.5 text-sm font-medium", range === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {t("stats.days", { count: value })}
          </button>
        ))}
      </div>

      {error && <Card className="text-sm text-danger">{t("errors.failed")}</Card>}
      {!report && !error && <Card className="text-sm text-muted">{t("loading")}</Card>}

      {report && report.loggedDays === 0 && <Card className="text-sm text-muted">{t("stats.empty")}</Card>}

      {report && report.loggedDays > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t("stats.avgCalories")} value={number(report.average!.calories)} detail={report.goals?.calories ? t("stats.goalIs", { value: number(report.goals.calories) }) : t("kcalUnit")} />
            <Tile label={t("stats.avgProtein")} value={`${number(report.average!.protein)} ${t("gramsShort")}`} detail={report.goals?.protein ? t("stats.goalIs", { value: number(report.goals.protein) }) : undefined} />
            <Tile label={t("stats.logged")} value={t("stats.loggedValue", { logged: report.loggedDays, total: range })} detail={t("stats.streak", { count: report.streak })} />
            <Tile
              label={t("stats.onGoal")}
              value={report.onGoalDays === null ? "–" : t("stats.loggedValue", { logged: report.onGoalDays, total: report.averagedDays })}
              detail={report.onGoalDays === null ? t("stats.noGoal") : t("stats.onGoalHint")}
            />
          </div>

          <Card className="glow flex flex-col gap-3">
            <h2 className="font-semibold">{range === 90 ? t("stats.caloriesWeekly") : t("stats.caloriesDaily")}</h2>
            <BarChart
              label={t("stats.caloriesDaily")}
              series={[{ id: "calories", label: t("kcalUnit"), tone: "accent" }]}
              groups={bars}
              formatValue={(value) => t("kcal", { value: Math.round(value) })}
              formatAxis={(value) => number(value)}
              groupHeading={t("stats.day")}
              footer={
                report.goals?.calories
                  ? (group) => {
                      const diff = Math.round(group.values[0]! - report.goals!.calories!);
                      return group.values[0] ? (diff >= 0 ? t("over", { value: number(diff) }) : t("left", { value: number(-diff) })) : null;
                    }
                  : undefined
              }
            />
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <h2 className="font-semibold">{t("stats.split")}</h2>
              {report.split && (
                <>
                  <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
                    {MACROS.map((macro) => (
                      <div key={macro.key} className={macro.bar} style={{ width: `${report.split![macro.key]}%` }} />
                    ))}
                  </div>
                  <ul className="grid grid-cols-3 gap-2 text-sm">
                    {MACROS.map((macro) => (
                      <li key={macro.key}>
                        <div className="flex items-center gap-1.5 font-medium">
                          <span className={cn("size-2.5 rounded-full", macro.bar)} aria-hidden />
                          {t(`macros.${macro.key}`)}
                        </div>
                        <div className="font-mono tabular-nums text-muted">
                          {report.split![macro.key]}% · {number(report.average![macro.key])} {t("gramsShort")}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-muted">{t("stats.byMeal")}</h3>
                {MEALS.map((meal) => {
                  const value = report.meals[meal];
                  const pct = report.average!.calories > 0 ? (value / report.average!.calories) * 100 : 0;
                  return (
                    <div key={meal} className="flex items-center gap-3 text-sm">
                      <span className="w-20 shrink-0">{t(`meals.${meal}`)}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full rounded-full bg-muted" style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <span className="w-20 shrink-0 text-end font-mono tabular-nums text-muted">{t("kcal", { value })}</span>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="flex flex-col gap-3">
              <h2 className="font-semibold">{t("stats.topFoods")}</h2>
              <ol className="flex flex-col divide-y divide-border">
                {report.topFoods.map((food) => (
                  <li key={food.name} className="flex items-center gap-3 py-2 text-sm">
                    <span className="emoji w-6 text-center text-lg" aria-hidden>
                      {food.emoji ?? "🍽️"}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{food.name}</span>
                    <span className="text-muted">{t("stats.times", { count: food.count })}</span>
                    <span className="w-20 text-end font-mono tabular-nums text-muted">{t("kcal", { value: food.calories })}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
          <p className="text-xs text-muted">{t("stats.note", { days: report.averagedDays, today: format.dateTime(new Date(`${today}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" }) })}</p>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="text-xl font-bold font-mono tabular-nums">{value}</div>
      {detail && <div className="text-xs text-muted">{detail}</div>}
    </Card>
  );
}
