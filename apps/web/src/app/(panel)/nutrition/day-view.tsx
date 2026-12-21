"use client";

import { addDays, MEALS, type Goals, type Nutrients } from "@panel/core/nutrition";
import type { EntryView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { AddFoodDialog } from "./add-food-dialog";
import { amountText, entryText, MACROS, useNumber } from "./format";
import type { MutationError, Nutrition } from "./use-nutrition";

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
                  <Button variant="ghost" className="h-8 px-2 text-text" onClick={() => setAdding(meal)} aria-label={t("addTo", { meal: t(`meals.${meal}`) })}>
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
                <span className="font-medium">{t(`macros.${macro.key}`)}</span>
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
  const number = useNumber();
  const text = entryText(entry, useLocale() === "en" ? "en" : "he");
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
          <span className="block text-xs text-muted">
            <bdi>{amountText(t, entry.amount, entry.unit, text.unitLabel)}</bdi> · {t("macroLine", { protein: number(entry.protein), carbs: number(entry.carbs), fat: number(entry.fat) })}
          </span>
        </span>
        <span className="text-sm font-medium font-mono tabular-nums">{t("kcal", { value: Math.round(entry.calories) })}</span>
      </button>
    </li>
  );
}

function EntryDialog({ nutrition, entry, onClose }: { nutrition: Nutrition; entry: EntryView; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const text = entryText(entry, useLocale() === "en" ? "en" : "he");
  const opened = useRef(false);
  const [amount, setAmount] = useState(String(entry.amount));
  const [meal, setMeal] = useState<MealSlot>(entry.meal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };
  const run = async (request: Promise<MutationError | null>) => {
    setBusy(true);
    const result = await request;
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) return;
    void run(nutrition.mutate("PATCH", `/entries/${entry.id}`, { amount: value, meal }));
  };

  return (
    <dialog
      ref={attach}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[min(92vw,24rem)] card p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
        <span className="emoji" aria-hidden>
          {entry.emoji ?? "🍽️"}
        </span>
        <bdi>{text.name}</bdi>
      </h2>
      <form method="post" onSubmit={save} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("amountIn", { unit: unitName(t, entry.unit, text.unitLabel) })}
          <Input type="number" inputMode="decimal" min="0" step="any" required value={amount} onChange={(event) => setAmount(event.target.value)} dir="ltr" />
        </label>
        <MealSelect value={meal} onChange={setMeal} />
        {error && <p className="text-sm text-danger">{t(`errors.${error}`)}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-danger"
            disabled={busy}
            onClick={() => (confirmDelete ? void run(nutrition.mutate("DELETE", `/entries/${entry.id}`)) : setConfirmDelete(true))}
          >
            <Trash2 aria-hidden className="size-4" />
            {confirmDelete ? t("confirmDelete") : t("delete")}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {t("save")}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

export function MealSelect({ value, onChange }: { value: MealSlot; onChange: (meal: MealSlot) => void }) {
  const t = useTranslations("nutrition");
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span id={labelId}>{t("meal")}</span>
      <div className="grid grid-cols-4 gap-1 rounded-full border border-border bg-surface p-0.5" role="radiogroup" aria-labelledby={labelId}>
        {MEALS.map((meal) => (
          <button
            key={meal}
            type="button"
            role="radio"
            aria-checked={value === meal}
            onClick={() => onChange(meal)}
            className={cn("cursor-pointer glow rounded-full px-1 py-1.5 text-xs font-medium transition", value === meal ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {t(`meals.${meal}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function unitName(t: ReturnType<typeof useTranslations<"nutrition">>, unit: EntryView["unit"], label: string | null): string {
  if (unit === "unit") return label || t("units.unit");
  return t(`units.${unit}`);
}
