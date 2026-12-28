"use client";

import { addDays, MEALS, scaleNutrients, sumNutrients, type Goals, type Nutrients } from "@panel/core/nutrition";
import type { EntryView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button, Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { AddFoodDialog } from "./add-food-dialog";
import { AmountField } from "./amount-field";
import { chosenOption, toLog, type TypedAmount } from "./amounts";
import { useBaseFoods } from "./base-food-cache";
import { amountText, entryText, MACROS, useLang, useNumber } from "./format";
import { entryAmountPatch, fromEntry, lacksWeight } from "./loggable";
import { BaseSource, ErrorText, Macros, MealSelect, Modal, SHEET, SheetForm, SheetHeader, Totals } from "./parts";
import { useSubmit, type Nutrition } from "./use-nutrition";

export function DayView({ nutrition, onSetGoals }: { nutrition: Nutrition; onSetGoals: () => void }) {
  const t = useTranslations("nutrition");
  const { data, loading, load, day, today, readOnly } = nutrition;
  const [adding, setAdding] = useState<MealSlot | null>(null);
  const [editing, setEditing] = useState<EntryView | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <DayNav day={day} today={today} onChange={(target) => void load(target)} />
      <Summary isToday={data.day === today} totals={data.totals} goals={data.goals} onSetGoals={readOnly ? undefined : onSetGoals} dimmed={loading} />

      <div className="grid gap-4 md:grid-cols-2">
        {MEALS.map((meal) => {
          const entries = data.entries.filter((entry) => entry.meal === meal);
          const calories = entries.reduce((sum, entry) => sum + entry.calories, 0);
          return (
            <Card key={meal} className={cn("flex flex-col gap-2 p-4", loading && "opacity-60")}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">
                  {t(`meals.${meal}`)}
                  {entries.length > 0 && <span className="ms-2 text-sm font-normal text-muted">{t("kcal", { value: Math.round(calories) })}</span>}
                </h2>
                {!readOnly && (
                  <Button variant="ghost" className="-me-2 h-11 px-3 text-text" onClick={() => setAdding(meal)} aria-label={t("addTo", { meal: t(`meals.${meal}`) })}>
                    <Plus aria-hidden className="size-4" />
                    {t("add")}
                  </Button>
                )}
              </div>
              {entries.length === 0 ? (
                <p className="text-sm text-muted">{t("mealEmpty")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border">
                  {entries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} onOpen={() => !readOnly && setEditing(entry)} />
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      {adding && <AddFoodDialog nutrition={nutrition} meal={adding} onClose={() => setAdding(null)} />}
      {editing && <EntryDialog nutrition={nutrition} entry={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function DayNav({ day, today, onChange }: { day: string; today: string; onChange: (day: string) => void }) {
  const t = useTranslations("nutrition");
  const format = useFormatter();
  const label =
    day === today
      ? t("today")
      : day === addDays(today, -1)
        ? t("yesterday")
        : format.dateTime(new Date(`${day}T12:00:00Z`), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" className="size-10 px-0" onClick={() => onChange(addDays(day, -1))} aria-label={t("previousDay")}>
        <ChevronRight aria-hidden className="size-4 ltr:-scale-x-100" />
      </Button>
      <div className="min-w-36 text-center font-semibold">{label}</div>
      <Button variant="outline" className="size-10 px-0" onClick={() => onChange(addDays(day, 1))} disabled={day >= today} aria-label={t("nextDay")}>
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      {day !== today && (
        <Button variant="ghost" className="text-text" onClick={() => onChange(today)}>
          {t("backToToday")}
        </Button>
      )}
    </div>
  );
}

function Summary({ isToday, totals, goals, onSetGoals, dimmed }: { isToday: boolean; totals: Nutrients; goals: Goals | null; onSetGoals?: () => void; dimmed: boolean }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const goal = goals?.calories ?? null;
  const left = goal !== null ? goal - totals.calories : null;
  const pct = goal ? Math.min(100, (totals.calories / goal) * 100) : 0;

  return (
    <Card className={cn("flex flex-col gap-5", dimmed && "opacity-60")}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted">{isToday ? t("eaten") : t("eatenThatDay")}</div>
          <div className="text-3xl font-bold font-mono tabular-nums">
            {number(totals.calories)}
            <span className="ms-1.5 text-base font-medium text-muted">{goal ? t("ofGoal", { goal: number(goal) }) : t("kcalUnit")}</span>
          </div>
        </div>
        {left !== null ? (
          <div className={cn("text-end text-sm font-medium", left < 0 ? "text-danger" : "text-muted")}>
            {left >= 0 ? t("left", { value: number(left) }) : t("over", { value: number(-left) })}
          </div>
        ) : (
          onSetGoals && (
            <Button variant="ghost" className="text-text" onClick={onSetGoals}>
              {t("goals.set")}
            </Button>
          )
        )}
      </div>
      {goal !== null && (
        <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={totals.calories} aria-label={t("eaten")}>
          <div className={cn("h-full rounded-full transition-all", left !== null && left < 0 ? "bg-danger" : "bg-muted")} style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="grid grid-cols-3 gap-4">
        {MACROS.map((macro) => {
          const value = totals[macro.key];
          const target = goals?.[macro.key] ?? null;
          return (
            <div key={macro.key} className="flex flex-col gap-1.5">
              <div className="flex flex-col text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-1">
                <span className={cn("font-medium", macro.text)}>{t(`macros.${macro.key}`)}</span>
                <span className="text-xs font-mono tabular-nums whitespace-nowrap text-muted sm:text-sm">
                  {/* Isolated left to right, so "33 / 150" never reads as "150 / 33" in Hebrew. */}
                  <bdi dir="ltr">
                    {number(value)}
                    {target ? ` / ${number(target)}` : ""}
                  </bdi>{" "}
                  {t("gramsShort")}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className={cn("h-full rounded-full", macro.bar)} style={{ width: `${target ? Math.min(100, (value / target) * 100) : value > 0 ? 100 : 0}%`, opacity: target ? 1 : 0.35 }} />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function EntryRow({ entry, onOpen }: { entry: EntryView; onOpen: () => void }) {
  const t = useTranslations("nutrition");
  const text = entryText(entry, useLang());
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full cursor-pointer items-center gap-3 py-2 text-start hover:text-text">
        <span className="emoji w-6 text-center text-xl" aria-hidden>
          {entry.emoji ?? "🍽️"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            <bdi>{text.name}</bdi>
          </span>
          <span className="flex flex-wrap gap-x-2 text-xs text-muted">
            <bdi>{amountText(t, entry.amount, entry.unit, text.unitLabel, entry.unitKind)}</bdi>
            <Macros values={entry} />
          </span>
        </span>
        <span className="text-sm font-medium font-mono tabular-nums">{t("kcal", { value: Math.round(entry.calories) })}</span>
      </button>
    </li>
  );
}

/** What an entry gave, and from there how to change it. */
function EntryDialog({ nutrition, entry, onClose }: { nutrition: Nutrition; entry: EntryView; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const number = useNumber();
  const titleId = useId();
  const base = useBaseFoods([entry.baseFoodId], nutrition.instanceId).get(entry.baseFoodId ?? "") ?? null;
  const food = fromEntry(entry, nutrition.data.foods, base, lang);
  const [editing, setEditing] = useState(false);
  // Null until changed, so a field left alone never re-saves a rounded number.
  const [typed, setTyped] = useState<TypedAmount | null>(null);
  const [meal, setMeal] = useState<MealSlot>(entry.meal);
  const { busy, error, run } = useSubmit(onClose);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const amount = typed ?? food.start;
  const log = toLog(food, amount.value, chosenOption(food.options, amount.id));
  const save = () => {
    if (log) void run(nutrition.mutate("PATCH", `/entries/${entry.id}`, { meal, ...(typed ? entryAmountPatch(entry, log) : {}) }));
  };
  const back = () => {
    setTyped(null);
    setMeal(entry.meal);
    setEditing(false);
  };
  const header = <SheetHeader key={String(editing)} titleId={titleId} title={food.name} emoji={entry.emoji} onBack={editing ? back : undefined} onClose={onClose} />;

  return (
    <Modal labelledBy={titleId} onClose={onClose} className={SHEET}>
      {header}
      {editing ? (
        <SheetForm
          key="edit"
          onSubmit={save}
          summary={<Totals totals={log && scaleNutrients(log.per, log.unit, log.amount)} />}
          footer={
            <Button type="submit" className="h-12 flex-1" disabled={busy || !log}>
              {t("save")}
            </Button>
          }
        >
          <AmountField large label={t("amount")} options={food.options} amount={amount} onChange={setTyped} unitWeight={food.unitWeight} usual={food.start} hint={lacksWeight(food) ? t("entryNoWeight") : null} />
          <MealSelect value={meal} onChange={setMeal} />
          <ErrorText error={error} />
        </SheetForm>
      ) : (
        <SheetForm
          key="view"
          onSubmit={() => setEditing(true)}
          summary={<Totals totals={sumNutrients([entry])} />}
          footer={
            <>
              <Button type="button" variant="ghost" className="h-12 text-danger" disabled={busy} onClick={() => (confirmDelete ? void run(nutrition.mutate("DELETE", `/entries/${entry.id}`)) : setConfirmDelete(true))}>
                <Trash2 aria-hidden className="size-4" />
                {confirmDelete ? t("confirmDelete") : t("delete")}
              </Button>
              <Button type="submit" className="h-12 flex-1">
                <Pencil aria-hidden className="size-4" />
                {t("edit")}
              </Button>
            </>
          }
        >
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">{t("amount")}</dt>
              <dd className="text-end font-medium">
                <bdi>{amountText(t, entry.amount, entry.unit, food.unitLabel, entry.unitKind)}</bdi>
                {entry.unit === "unit" && entry.servingGrams !== null && <bdi className="block text-xs font-normal text-muted">{t("equalsGrams", { value: number(entry.amount * entry.servingGrams) })}</bdi>}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">{t("meal")}</dt>
              <dd className="font-medium">{t(`meals.${entry.meal}`)}</dd>
            </div>
          </dl>
          {base && <BaseSource food={base} />}
          <ErrorText error={error} />
        </SheetForm>
      )}
    </Modal>
  );
}
