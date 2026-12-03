"use client";

import { basisOf, matchScore, scaleNutrients, type Nutrients } from "@panel/core/nutrition";
import { BUILTIN_FOODS } from "@panel/core/nutrition-foods";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { FoodUnit, MealSlot } from "@panel/db/schema";
import { ArrowRight, PencilLine, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { MealSelect, unitName } from "./day-view";
import { amountText, MACROS, useNumber } from "./format";
import type { MutationError, Nutrition } from "./use-nutrition";

/** Anything that can be logged: a recent food, a saved one or one from the built-in list. */
interface Candidate {
  id: string;
  source: "recent" | "mine" | "builtin";
  name: string;
  emoji: string | null;
  unit: FoodUnit;
  unitLabel: string | null;
  serving: number;
  /** Per 100 g/ml or per unit. */
  per: Nutrients;
  foodId: string | null;
  builtinKey: string | null;
}

const MAX_RESULTS = 30;

export function AddFoodDialog({ nutrition, meal, onClose }: { nutrition: Nutrition; meal: MealSlot; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const locale = useLocale() === "en" ? "en" : "he";
  const opened = useRef(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [manual, setManual] = useState(false);
  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };

  const candidates = useMemo(() => {
    const { recent, foods } = nutrition.data;
    const saved = new Map(foods.map((food) => [food.id, food]));
    // A recent food that came from a saved or built-in food shows that food's current values:
    // the server logs with them, so the preview must match.
    const currentValues = (food: (typeof recent)[number]) => {
      const source = (food.foodId && saved.get(food.foodId)) || (food.builtinKey && BUILTIN_FOODS.find((item) => item.key === food.builtinKey));
      return source && source.unit === food.unit ? source : food;
    };
    const list: Candidate[] = [
      ...recent.map((food, index) => ({
        id: `r${index}`,
        source: "recent" as const,
        name: food.name,
        emoji: food.emoji,
        unit: food.unit,
        unitLabel: food.unitLabel,
        serving: food.lastAmount,
        per: currentValues(food),
        foodId: food.foodId,
        builtinKey: food.builtinKey,
      })),
      ...foods.map((food) => ({
        id: `m${food.id}`,
        source: "mine" as const,
        name: food.name,
        emoji: food.emoji,
        unit: food.unit,
        unitLabel: food.unitLabel,
        serving: food.serving,
        per: food,
        foodId: food.id,
        builtinKey: null,
      })),
      ...BUILTIN_FOODS.map((food) => ({
        id: `b${food.key}`,
        source: "builtin" as const,
        name: food[locale],
        emoji: food.emoji,
        unit: food.unit,
        unitLabel: food.unitLabel?.[locale] ?? null,
        serving: food.serving,
        per: food,
        foodId: null,
        builtinKey: food.key,
      })),
    ];
    return list;
  }, [nutrition.data, locale]);

  const results = useMemo(() => {
    const seen = new Set<string>();
    const order = { recent: 0, mine: 1, builtin: 2 };
    const scored = candidates
      .map((candidate) => ({ candidate, score: matchScore(candidate.name, query) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || order[a.candidate.source] - order[b.candidate.source]);
    const out: Candidate[] = [];
    for (const { candidate } of scored) {
      // The same food can be both recent and saved: show it once, the recent way.
      const key = `${candidate.name.toLowerCase()}|${candidate.unit}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(candidate);
      if (out.length >= MAX_RESULTS) break;
    }
    return out;
  }, [candidates, query]);

  return (
    <dialog
      ref={attach}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto flex max-h-[min(90vh,40rem)] w-[min(94vw,28rem)] flex-col rounded-xl border border-border bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold">{t("addTo", { meal: t(`meals.${meal}`) })}</h2>
        <Button variant="ghost" className="h-8 px-2" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
      {picked ? (
        <AmountStep nutrition={nutrition} candidate={picked} meal={meal} onBack={() => setPicked(null)} onDone={onClose} />
      ) : manual ? (
        <ManualStep nutrition={nutrition} meal={meal} initialName={query} onBack={() => setManual(false)} onDone={onClose} />
      ) : (
        <div className="flex min-h-0 flex-col gap-3 p-5">
          <label className="relative block">
            <span className="sr-only">{t("search")}</span>
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("searchPlaceholder")} className="ps-9" />
          </label>
          <ul className="-mx-2 flex min-h-0 flex-col overflow-y-auto">
            {results.map((candidate) => (
              <li key={candidate.id}>
                <CandidateRow candidate={candidate} onPick={() => setPicked(candidate)} />
              </li>
            ))}
            {results.length === 0 && <li className="px-2 py-3 text-sm text-muted">{t("noResults")}</li>}
          </ul>
          <Button variant="outline" className="shrink-0" onClick={() => setManual(true)}>
            <PencilLine aria-hidden className="size-4" />
            {t("manual")}
          </Button>
          <p className="text-xs text-muted">{t("builtinNote")}</p>
        </div>
      )}
    </dialog>
  );
}

function CandidateRow({ candidate, onPick }: { candidate: Candidate; onPick: () => void }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const basis = candidate.unit === "unit" ? unitName(t, candidate.unit, candidate.unitLabel) : t(`units.per100_${candidate.unit}`);
  return (
    <button type="button" onClick={onPick} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-start hover:bg-surface-2">
      <span className="emoji w-6 text-center text-xl" aria-hidden>
        {candidate.emoji ?? "🍽️"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{candidate.name}</span>
        <span className="block text-xs text-muted">
          {t("kcal", { value: Math.round(candidate.per.calories) })} {basis} · {t("macroLine", { protein: number(candidate.per.protein), carbs: number(candidate.per.carbs), fat: number(candidate.per.fat) })}
        </span>
      </span>
      {candidate.source !== "builtin" && (
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{t(`source.${candidate.source}`)}</span>
      )}
    </button>
  );
}

function presets(unit: FoodUnit, serving: number): number[] {
  const base = unit === "unit" ? [1, 2, 3] : unit === "ml" ? [100, 200, 250, 330] : [50, 100, 150, 200];
  return [...new Set([serving, ...base])].sort((a, b) => a - b).slice(0, 5);
}

function AmountStep({ nutrition, candidate, meal: initialMeal, onBack, onDone }: { nutrition: Nutrition; candidate: Candidate; meal: MealSlot; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const [amount, setAmount] = useState(String(candidate.serving));
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const value = Number(amount);
  const totals = value > 0 ? scaleNutrients(candidate.per, candidate.unit, value) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(value > 0)) return;
    setBusy(true);
    const result = await nutrition.mutate("POST", "/entries", {
      day: nutrition.day,
      meal,
      name: candidate.name,
      emoji: candidate.emoji,
      amount: value,
      unit: candidate.unit,
      unitLabel: candidate.unitLabel,
      per: candidate.per,
      foodId: candidate.foodId,
      builtinKey: candidate.foodId ? null : candidate.builtinKey,
      saveFood: candidate.source === "recent" && !candidate.foodId && !candidate.builtinKey ? saveFood : false,
    });
    setBusy(false);
    if (result) setError(result);
    else onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto p-5">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-text">
        <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("backToSearch")}
      </button>
      <div className="flex items-center gap-3">
        <span className="emoji text-3xl" aria-hidden>
          {candidate.emoji ?? "🍽️"}
        </span>
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{candidate.name}</div>
          <div className="text-xs text-muted">
            {t("kcal", { value: Math.round(candidate.per.calories) })} {candidate.unit === "unit" ? unitName(t, candidate.unit, candidate.unitLabel) : t(`units.per100_${candidate.unit}`)}
          </div>
        </div>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("amountIn", { unit: unitName(t, candidate.unit, candidate.unitLabel) })}
        <Input type="number" inputMode="decimal" min="0" step="any" required autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} dir="ltr" />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {presets(candidate.unit, candidate.serving).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setAmount(String(preset))}
            className={cn("cursor-pointer rounded-full border px-3 py-1 text-xs font-medium", value === preset ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border text-muted hover:text-text")}
          >
            {amountText(t, preset, candidate.unit, candidate.unitLabel)}
          </button>
        ))}
      </div>
      <Totals totals={totals} number={number} />
      <MealSelect value={meal} onChange={setMeal} />
      {candidate.source === "recent" && !candidate.foodId && !candidate.builtinKey && (
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={saveFood} onChange={(event) => setSaveFood(event.target.checked)} className="size-4 accent-[var(--accent)]" />
          {t("saveToMine")}
        </label>
      )}
      {error && <p className="text-sm text-danger">{t(`errors.${error}`)}</p>}
      <Button type="submit" disabled={busy || !totals}>
        {t("addTo", { meal: t(`meals.${meal}`) })}
      </Button>
    </form>
  );
}

function Totals({ totals, number }: { totals: Nutrients | null; number: (value: number) => string }) {
  const t = useTranslations("nutrition");
  return (
    <div className="grid grid-cols-4 gap-2 rounded-lg bg-surface-2 p-3 text-center">
      <div>
        <div className="text-lg font-bold font-mono tabular-nums">{totals ? number(totals.calories) : "–"}</div>
        <div className="text-xs text-muted">{t("kcalUnit")}</div>
      </div>
      {MACROS.map((macro) => (
        <div key={macro.key}>
          <div className={cn("text-lg font-bold font-mono tabular-nums", macro.text)}>{totals ? number(totals[macro.key]) : "–"}</div>
          <div className="text-xs text-muted">{t(`macros.${macro.key}`)}</div>
        </div>
      ))}
    </div>
  );
}

function ManualStep({ nutrition, meal: initialMeal, initialName, onBack, onDone }: { nutrition: Nutrition; meal: MealSlot; initialName: string; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("nutrition");
  const [name, setName] = useState(initialName);
  const [per100, setPer100] = useState(false);
  const [amount, setAmount] = useState("100");
  const [values, setValues] = useState({ calories: "", protein: "", carbs: "", fat: "" });
  const [meal, setMeal] = useState(initialMeal);
  const [saveFood, setSaveFood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);

  const num = (value: string) => (value.trim() === "" ? 0 : Number(value));
  const per: Nutrients = { calories: num(values.calories), protein: num(values.protein), carbs: num(values.carbs), fat: num(values.fat) };
  const unit: FoodUnit = per100 ? "g" : "unit";
  const grams = per100 ? Number(amount) : 1;
  const valid = name.trim().length > 0 && values.calories.trim() !== "" && Object.values(per).every((v) => Number.isFinite(v) && v >= 0) && grams > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const result = await nutrition.mutate("POST", "/entries", {
      day: nutrition.day,
      meal,
      name: name.trim(),
      emoji: guessItemEmoji(name),
      amount: grams,
      unit,
      unitLabel: per100 ? null : t("serving"),
      per,
      saveFood,
    });
    setBusy(false);
    if (result) setError(result);
    else onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto p-5">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-text">
        <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("backToSearch")}
      </button>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("foodName")}
        <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} autoFocus />
      </label>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface p-0.5" role="radiogroup" aria-label={t("valuesFor")}>
        {[false, true].map((option) => (
          <button
            key={String(option)}
            type="button"
            role="radio"
            aria-checked={per100 === option}
            onClick={() => setPer100(option)}
            className={cn("cursor-pointer rounded-md py-1.5 text-xs font-medium", per100 === option ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {option ? t("per100") : t("perServing")}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {(["calories", "protein", "carbs", "fat"] as const).map((key) => (
          <label key={key} className="flex flex-col gap-1.5 text-sm font-medium">
            {key === "calories" ? t("kcalUnit") : `${t(`macros.${key}`)} (${t("gramsShort")})`}
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              required={key === "calories"}
              value={values[key]}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
              dir="ltr"
            />
          </label>
        ))}
      </div>
      {per100 && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("amountIn", { unit: t("units.g") })}
          <Input type="number" inputMode="decimal" min="0" step="any" required value={amount} onChange={(event) => setAmount(event.target.value)} dir="ltr" />
          {valid && (
            <span className="text-xs font-normal text-muted">{t("kcal", { value: Math.round((per.calories * grams) / basisOf("g")) })}</span>
          )}
        </label>
      )}
      <MealSelect value={meal} onChange={setMeal} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={saveFood} onChange={(event) => setSaveFood(event.target.checked)} className="size-4 accent-[var(--accent)]" />
        {t("saveToMine")}
      </label>
      {error && <p className="text-sm text-danger">{t(`errors.${error}`)}</p>}
      <Button type="submit" disabled={busy || !valid}>
        {t("addTo", { meal: t(`meals.${meal}`) })}
      </Button>
    </form>
  );
}
