"use client";

import { baseFoodLog, basisOf, defaultLogMode, localized, matchScore, scaleNutrients, type Nutrients, type Serving } from "@panel/core/nutrition";
import { BUILTIN_FOODS } from "@panel/core/nutrition-foods";
import type { BaseFoodView } from "@panel/core/nutrition-store";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { FoodUnit, LogMode, MealSlot } from "@panel/db/schema";
import { ArrowRight, PencilLine, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { MealSelect, unitName } from "./day-view";
import { amountText, entryText, MACROS, useNumber } from "./format";
import { useBaseFoods } from "./use-base-foods";
import type { MutationError, Nutrition } from "./use-nutrition";

/** Anything that can be logged: a recent food, a saved one, a base food or one from the built-in list. */
interface Candidate {
  id: string;
  source: "recent" | "mine" | "base" | "builtin";
  name: string;
  /** Every name it can be found by: both languages for base and built-in foods. */
  search: string[];
  /** Set for foods of the shared database, which are logged by serving or by weight. */
  base: BaseFoodView | null;
  /** How it was logged last time (recent base foods). */
  mode: LogMode | null;
  servingKey: string | null;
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
  const baseFoods = useBaseFoods();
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
    const baseById = new Map(baseFoods.map((food) => [food.id, food]));
    const fromBase = (food: BaseFoodView, id: string, source: "recent" | "base"): Candidate => ({
      id,
      source,
      name: localized(food.nameHe, food.nameEn, locale),
      search: [food.nameHe, food.nameEn],
      base: food,
      mode: null,
      servingKey: null,
      emoji: food.emoji,
      unit: "g",
      unitLabel: null,
      serving: 100,
      per: food.per100,
      foodId: null,
      builtinKey: null,
    });
    const list: Candidate[] = [
      ...recent.map((food, index) => {
        const base = food.baseFoodId ? baseById.get(food.baseFoodId) : undefined;
        // A recent base food opens like the base food, on the mode and amount used last time.
        if (base) return { ...fromBase(base, `r${index}`, "recent"), mode: food.logMode, servingKey: food.servingKey, serving: food.lastAmount };
        const text = entryText(food, locale);
        return {
          id: `r${index}`,
          source: "recent" as const,
          name: text.name,
          search: food.names ? [food.names.he, food.names.en] : [text.name],
          base: null,
          mode: null,
          servingKey: null,
          emoji: food.emoji,
          unit: food.unit,
          unitLabel: text.unitLabel,
          serving: food.lastAmount,
          per: currentValues(food),
          foodId: food.foodId,
          builtinKey: food.builtinKey,
        };
      }),
      ...foods.map((food) => ({
        id: `m${food.id}`,
        source: "mine" as const,
        name: food.name,
        search: [food.name],
        base: null,
        mode: null,
        servingKey: null,
        emoji: food.emoji,
        unit: food.unit,
        unitLabel: food.unitLabel,
        serving: food.serving,
        per: food,
        foodId: food.id,
        builtinKey: null,
      })),
      ...baseFoods.map((food) => fromBase(food, `s${food.id}`, "base")),
      ...BUILTIN_FOODS.map((food) => ({
        id: `b${food.key}`,
        source: "builtin" as const,
        name: food[locale],
        search: [food.he, food.en],
        base: null,
        mode: null,
        servingKey: null,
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
  }, [nutrition.data, locale, baseFoods]);

  const results = useMemo(() => {
    const seen = new Set<string>();
    const order = { recent: 0, mine: 1, base: 2, builtin: 3 };
    // Hebrew or English finds a food whatever language the app is in.
    const scored = candidates
      .map((candidate) => ({ candidate, score: Math.max(...candidate.search.map((name) => matchScore(name, query))) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || order[a.candidate.source] - order[b.candidate.source]);
    const out: Candidate[] = [];
    for (const { candidate } of scored) {
      // The same food can be both recent and saved: show it once, the recent way. A base food
      // also hides the built-in food of the same name (the base food ranks first and has servings).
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
      className="m-auto flex max-h-[min(90vh,40rem)] w-[min(94vw,28rem)] flex-col card p-0 text-text backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold">{t("addTo", { meal: t(`meals.${meal}`) })}</h2>
        <Button variant="ghost" className="h-8 px-2" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
      {picked?.base ? (
        <BaseAmountStep nutrition={nutrition} candidate={picked} base={picked.base} meal={meal} onBack={() => setPicked(null)} onDone={onClose} />
      ) : picked ? (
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
        <span className="block truncate font-medium">
          <bdi>{candidate.name}</bdi>
        </span>
        <span className="block text-xs text-muted">
          {t("kcal", { value: Math.round(candidate.per.calories) })} {basis} · {t("macroLine", { protein: number(candidate.per.protein), carbs: number(candidate.per.carbs), fat: number(candidate.per.fat) })}
        </span>
      </span>
      {(candidate.source === "recent" || candidate.source === "mine") && (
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
    <form method="post" onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto p-5">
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

const SERVING_PRESETS = [0.5, 1, 1.5, 2, 3];
const round1 = (value: number) => Math.round(value * 10) / 10;

/** A base food: by serving (how many of which serving) or by weight (grams), with a live preview. */
function BaseAmountStep({
  nutrition,
  candidate,
  base,
  meal: initialMeal,
  onBack,
  onDone,
}: {
  nutrition: Nutrition;
  candidate: Candidate;
  base: BaseFoodView;
  meal: MealSlot;
  onBack: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("nutrition");
  const locale = useLocale() === "en" ? "en" : "he";
  const number = useNumber();
  const hasServings = base.servings.length > 0;
  // A food without servings can only be weighed; a recent one opens the way it was logged.
  const startMode: LogMode = candidate.mode && (candidate.mode === "weight" || hasServings) ? candidate.mode : defaultLogMode(base);
  const remembered = candidate.servingKey && base.servings.some((serving) => serving.key === candidate.servingKey) ? candidate.servingKey : null;
  const [mode, setMode] = useState<LogMode>(startMode);
  const [servingKey, setServingKey] = useState<string | null>(remembered ?? base.servings[0]?.key ?? null);
  const [quantity, setQuantity] = useState(String(candidate.mode === startMode ? candidate.serving : startMode === "serving" ? 1 : 100));
  const [meal, setMeal] = useState(initialMeal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);

  const label = (serving: Serving) => localized(serving.labelHe, serving.labelEn, locale);
  const value = Number(quantity);
  const log = value > 0 ? baseFoodLog(base, mode, value, servingKey) : null;
  const totals = log ? scaleNutrients(log.per, log.unit, log.amount) : null;
  const serving = base.servings.find((item) => item.key === servingKey) ?? null;

  // Switching keeps the same amount of food: 2 slices of 30 g become 60 g and back.
  const switchMode = (next: LogMode) => {
    if (next === mode) return;
    if (log && next === "weight") setQuantity(String(round1(log.grams)));
    if (log && next === "serving" && serving) setQuantity(String(round1(log.grams / serving.grams) || 1));
    setMode(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!log) return;
    setBusy(true);
    const result = await nutrition.mutate("POST", "/entries", {
      day: nutrition.day,
      meal,
      name: candidate.name,
      emoji: base.emoji,
      amount: log.amount,
      unit: log.unit,
      unitLabel: log.serving ? label(log.serving) : null,
      per: log.per,
      baseFoodId: base.id,
      mode: log.mode,
      servingKey: log.serving?.key ?? null,
    });
    setBusy(false);
    if (result) setError(result);
    else onDone();
  };

  const chip = (active: boolean) =>
    cn("cursor-pointer rounded-full border px-3 py-1 text-xs font-medium", active ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border text-muted hover:text-text");

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto p-5">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-text">
        <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("backToSearch")}
      </button>
      <div className="flex items-center gap-3">
        <span className="emoji text-3xl" aria-hidden>
          {base.emoji ?? "🍽️"}
        </span>
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">
            <bdi>{candidate.name}</bdi>
          </div>
          <div className="text-xs text-muted">
            {t("kcal", { value: Math.round(base.per100.calories) })} {t("units.per100_g")}
          </div>
        </div>
      </div>
      {hasServings && (
        <div className="grid grid-cols-2 gap-1 rounded-full border border-border bg-surface p-0.5" role="radiogroup" aria-label={t("logBy")}>
          {(["serving", "weight"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={mode === option}
              onClick={() => switchMode(option)}
              className={cn("cursor-pointer glow rounded-full py-1.5 text-xs font-medium", mode === option ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
            >
              {option === "serving" ? t("byServing") : t("byWeight")}
            </button>
          ))}
        </div>
      )}
      {mode === "serving" && serving ? (
        <>
          {base.servings.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("servingChoice")}>
              {base.servings.map((item) => (
                <button key={item.key} type="button" role="radio" aria-checked={item.key === servingKey} onClick={() => setServingKey(item.key)} className={chip(item.key === servingKey)}>
                  <bdi>{t("servingGrams", { label: label(item), value: number(item.grams) })}</bdi>
                </button>
              ))}
            </div>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("amountIn", { unit: label(serving) })}
            <Input type="number" inputMode="decimal" min="0" step="any" required autoFocus value={quantity} onChange={(event) => setQuantity(event.target.value)} dir="ltr" />
            {log && (
              <span className="text-xs font-normal text-muted">
                <bdi>{t("equalsGrams", { value: number(log.grams) })}</bdi>
              </span>
            )}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {SERVING_PRESETS.map((preset) => (
              <button key={preset} type="button" onClick={() => setQuantity(String(preset))} className={chip(value === preset)}>
                <bdi>{amountText(t, preset, "unit", label(serving))}</bdi>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("amountIn", { unit: t("units.g") })}
            <Input type="number" inputMode="decimal" min="0" step="any" required autoFocus value={quantity} onChange={(event) => setQuantity(event.target.value)} dir="ltr" />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {presets("g", 100).map((preset) => (
              <button key={preset} type="button" onClick={() => setQuantity(String(preset))} className={chip(value === preset)}>
                {amountText(t, preset, "g", null)}
              </button>
            ))}
          </div>
        </>
      )}
      <Totals totals={totals} number={number} />
      <MealSelect value={meal} onChange={setMeal} />
      <p className="text-xs text-muted">
        {t("baseSource")}{" "}
        <a href={base.sourceUrl} target="_blank" rel="noreferrer noopener" className="underline hover:text-text">
          {t("sourceLink")}
        </a>
      </p>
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
    <form method="post" onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto p-5">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-text">
        <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("backToSearch")}
      </button>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("foodName")}
        <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} autoFocus />
      </label>
      <div className="grid grid-cols-2 gap-1 rounded-full border border-border bg-surface p-0.5" role="radiogroup" aria-label={t("valuesFor")}>
        {[false, true].map((option) => (
          <button
            key={String(option)}
            type="button"
            role="radio"
            aria-checked={per100 === option}
            onClick={() => setPer100(option)}
            className={cn("cursor-pointer glow rounded-full py-1.5 text-xs font-medium", per100 === option ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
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
