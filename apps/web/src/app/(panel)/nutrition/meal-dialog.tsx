"use client";

import { plausibleWeighed } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { MealSlot, SavedMealKind } from "@panel/db/schema";
import { Pencil, PencilLine, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { chosenOption, keepAmount, optionsFor, toLog, type TypedAmount } from "./amounts";
import { useBaseFoods } from "./base-food-cache";
import { FoodValues, useFoodValues, WeightPrompt } from "./counted-by";
import { NameAndEmoji } from "./food-dialog";
import { FoodPicker } from "./food-picker";
import { mealNow, useLang } from "./format";
import { fromTyped, MAX_PORTIONS, type Loggable } from "./loggable";
import { amountOf, draftFacts, itemsOf, itemTotals, mealItemInputs, type DraftItem } from "./meal-items";
import { Breakdown, ErrorText, IconButton, Macros, MealSelect, Modal, OffAttribution, SHEET, SheetForm, SheetHeader } from "./parts";
import { useFoodSearch } from "./use-food-search";
import { useSubmit, type Nutrition } from "./use-nutrition";

const MAX_ITEMS = 60;
const MAX_WEIGHT = 100_000;

type Step = { kind: "form" } | { kind: "pick" } | { kind: "typed"; item: DraftItem | null };

/** What was changed about an item here; the saved items themselves gain more units once their foods arrive. */
type Change = Partial<Pick<DraftItem, "food" | "amount" | "typed">>;

/** Builds or edits a saved meal or a recipe, from foods found with the same search as logging or typed by hand. */
export function MealDialog({ nutrition, meal, kind, onClose }: { nutrition: Nutrition; meal: SavedMealView | null; kind: SavedMealKind; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const titleId = useId();
  const recipe = kind === "recipe";
  const [name, setName] = useState(meal?.name ?? "");
  const [emoji, setEmoji] = useState<string | null>(meal?.emoji ?? null);
  const [slot, setSlot] = useState<MealSlot | null>(meal ? meal.slot : mealNow);
  const [portions, setPortions] = useState(String(meal?.portions ?? 1));
  const [weight, setWeight] = useState(meal?.finalWeight ? String(meal.finalWeight) : "");
  const [weightDone, setWeightDone] = useState(true);
  const [instructions, setInstructions] = useState(meal?.instructions ?? "");
  const [favorite, setFavorite] = useState(meal?.favorite ?? false);
  const [added, setAdded] = useState<DraftItem[]>([]);
  const [changed, setChanged] = useState<Record<number, Change>>({});
  const [removed, setRemoved] = useState<readonly number[]>([]);
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const { busy, error, run } = useSubmit(onClose);
  const search = useFoodSearch(nutrition.instanceId);
  const bases = useBaseFoods(meal?.items.map((item) => item.baseFoodId) ?? [], nutrition.instanceId);

  const savedCount = meal?.items.length ?? 0;
  const items = [...(meal ? itemsOf(meal, nutrition.data.foods, bases, lang) : []), ...added].filter((item) => !removed.includes(item.key)).map((item) => ({ ...item, ...changed[item.key] }));
  const count = Number(portions);
  const goodCount = count > 0 && count <= MAX_PORTIONS;
  const finalWeight = weight.trim() === "" ? null : Number(weight);
  const goodWeight = finalWeight === null || (finalWeight > 0 && finalWeight <= MAX_WEIGHT);
  const facts = draftFacts(items, count, finalWeight);
  const tooLight = finalWeight !== null && facts.per100 !== null && !plausibleWeighed(facts.per100);
  // A meal of weighed foods knows its weight; the field is there only when it does not.
  const asksWeight = recipe || meal?.finalWeight != null || weight !== "" || facts.partsWithoutWeight > 0;
  const inputs = mealItemInputs(items);
  const valid = name.trim().length > 0 && goodCount && goodWeight && inputs !== null && inputs.length > 0;

  const change = (key: number, next: Change) => setChanged({ ...changed, [key]: { ...changed[key], ...next } });
  const toForm = () => setStep({ kind: "form" });
  const add = (food: Loggable, amount: TypedAmount | null = null, typed = false) => {
    const key = savedCount + added.length;
    setAdded([...added, { key, food, amount, typed }]);
    // A typed ingredient already has its amount.
    setFocusKey(typed ? null : key);
    toForm();
    search.setQuery("");
  };
  const submit = () => {
    if (!valid) return;
    void run(
      nutrition.mealRequest(meal ? "PUT" : "POST", meal ? `/${meal.id}` : "", {
        name: name.trim(),
        emoji: emoji ?? guessItemEmoji(name),
        portions: count,
        favorite,
        kind,
        finalWeight,
        ...(recipe ? { instructions: instructions.trim() || null } : { slot }),
        items: inputs,
      }),
    );
  };

  if (step.kind !== "form") {
    const title = step.kind === "pick" ? t(recipe ? "saved.addIngredient" : "saved.addItem") : t(step.item ? "saved.editTyped" : "saved.addTyped");
    return (
      <Modal labelledBy={titleId} onClose={onClose} className={SHEET}>
        <SheetHeader key={title} titleId={titleId} title={title} onBack={toForm} onClose={onClose} />
        {step.kind === "pick" ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <FoodPicker nutrition={nutrition} search={search} onPick={(food) => add(food)} />
            <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => setStep({ kind: "typed", item: null })}>
              <PencilLine aria-hidden className="size-4" />
              {t("saved.addTyped")}
            </Button>
          </div>
        ) : (
          <TypedItem
            item={step.item}
            initialName={search.query}
            onDone={(food, amount) => {
              if (!step.item) return add(food, amount, true);
              change(step.item.key, { food, amount, typed: true });
              toForm();
            }}
          />
        )}
      </Modal>
    );
  }

  return (
    <Modal labelledBy={titleId} onClose={onClose} className={SHEET}>
      <SheetHeader key="form" titleId={titleId} title={t(recipe ? (meal ? "saved.editRecipe" : "saved.newRecipe") : meal ? "saved.edit" : "saved.new")} onClose={onClose} />
      <SheetForm
        onSubmit={submit}
        footer={
          <>
            <Button type="button" variant="outline" className="h-12" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" className="h-12 flex-1" disabled={busy || !valid}>
              {t("save")}
            </Button>
          </>
        }
      >
        <NameAndEmoji label={t(recipe ? "saved.recipeName" : "saved.mealName")} name={name} onName={setName} emoji={emoji} onEmoji={setEmoji} />
        {!recipe && <MealSelect label={t("saved.slot")} value={slot} onChange={setSlot} />}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t(recipe ? "saved.ingredients" : "saved.items")}</h3>
          {items.length === 0 ? (
            <p className="text-sm text-muted">{t(recipe ? "saved.noIngredients" : "saved.noItems")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border ps-3 pe-1">
              {items.map((item) => (
                <ItemEditor key={item.key} item={item} autoFocus={item.key === focusKey} onAmount={(amount) => change(item.key, { amount })} onEdit={() => setStep({ kind: "typed", item })} onRemove={() => setRemoved([...removed, item.key])} />
              ))}
            </ul>
          )}
          <Button type="button" variant="outline" className="h-11" disabled={items.length >= MAX_ITEMS} onClick={() => setStep({ kind: "pick" })}>
            <Plus aria-hidden className="size-4" />
            {t(recipe ? "saved.addIngredient" : "saved.addItem")}
          </Button>
        </section>
        <div className="grid grid-cols-2 items-start gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t(recipe ? "saved.servings" : "saved.portions")}
            <Input type="number" inputMode="decimal" min="0" max={MAX_PORTIONS} step="any" required value={portions} onChange={(event) => setPortions(event.target.value)} dir="ltr" className="h-11" />
          </label>
          {asksWeight && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t(recipe ? "saved.finalWeight" : "saved.totalWeight")}
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                max={MAX_WEIGHT}
                step="any"
                value={weight}
                onChange={(event) => setWeight(event.target.value)}
                // "80" on the way to "800" is not a mistake yet.
                onFocus={() => setWeightDone(false)}
                onBlur={() => setWeightDone(true)}
                aria-invalid={tooLight && weightDone}
                dir="ltr"
                className="h-11"
              />
            </label>
          )}
          {tooLight && weightDone && (
            <p role="alert" className="col-span-2 -mt-1 text-xs text-danger">
              {t("errors.implausible_weight")}
            </p>
          )}
        </div>
        {items.length > 0 && <Breakdown facts={facts} recipe={recipe} single={!goodCount || count === 1} />}
        {recipe && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("saved.instructions")}
            <textarea
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              maxLength={10_000}
              rows={6}
              dir="auto"
              placeholder={t("saved.instructionsPlaceholder")}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm leading-relaxed font-normal placeholder:text-muted"
            />
          </label>
        )}
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-5 accent-[var(--accent)]" />
          {t("foods.favorite")}
        </label>
        {items.some((item) => item.food.base?.source === "off") && <OffAttribution />}
        <ErrorText error={error} />
      </SheetForm>
    </Modal>
  );
}

function ItemEditor({ item, autoFocus, onAmount, onEdit, onRemove }: { item: DraftItem; autoFocus: boolean; onAmount: (amount: TypedAmount) => void; onEdit: () => void; onRemove: () => void }) {
  const t = useTranslations("nutrition");
  const { food } = item;
  const totals = itemTotals(item);
  return (
    <li className="flex flex-col gap-1.5 py-2">
      <div className="flex items-center gap-2">
        <span className="emoji text-xl" aria-hidden>
          {food.emoji ?? "🍽️"}
        </span>
        <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium wrap-anywhere" title={food.name}>
          <bdi>{food.name}</bdi>
        </span>
        {!food.foodId && !food.baseFoodId && (
          <IconButton label={t("foods.editNamed", { name: food.name })} onClick={onEdit}>
            <Pencil aria-hidden className="size-4" />
          </IconButton>
        )}
        <IconButton label={t("saved.removeItem", { name: food.name })} onClick={onRemove}>
          <X aria-hidden className="size-4" />
        </IconButton>
      </div>
      <div className="flex flex-col gap-1.5 pe-2">
        <AmountField hideLabel label={`${t("amount")}: ${food.name}`} options={food.options} amount={amountOf(item)} onChange={onAmount} unitWeight={food.unitWeight} autoFocus={autoFocus} />
        {totals && (
          <span className="flex flex-wrap gap-x-2 text-xs text-muted">
            {t("kcal", { value: Math.round(totals.calories) })}
            <Macros values={totals} />
          </span>
        )}
      </div>
    </li>
  );
}

/** An ingredient that is in no list: a name, its values and how much of it. */
function TypedItem({ item, initialName, onDone }: { item: DraftItem | null; initialName: string; onDone: (food: Loggable, amount: TypedAmount) => void }) {
  const t = useTranslations("nutrition");
  const [name, setName] = useState(item?.food.name ?? initialName);
  const [emoji, setEmoji] = useState<string | null>(item?.food.emoji ?? null);
  const values = useFoodValues(item && { ...item.food, ...item.food.per });
  const [typed, setAmount] = useState<TypedAmount | null>(item && amountOf(item));
  const options = optionsFor(values);
  const amount = keepAmount(typed, options, values);
  const { unit, unitKind, unitLabel, unitWeight, per } = values;
  const log = per && toLog({ unit, unitWeight, per }, amount.value, chosenOption(options, amount.id));
  const valid = name.trim().length > 0 && log !== null && !values.badWeight;
  const submit = () => {
    if (valid && per) onDone(fromTyped(name.trim(), emoji ?? guessItemEmoji(name), { unit, unitKind, unitLabel, unitWeight }, per, amount), amount);
  };
  return (
    <>
      <SheetForm
        onSubmit={submit}
        footer={
          <Button type="submit" className="h-12 flex-1" disabled={!valid}>
            {item ? t("saved.updateTyped") : t("add")}
          </Button>
        }
      >
        <NameAndEmoji label={t("foodName")} name={name} onName={setName} emoji={emoji} onEmoji={setEmoji} />
        <AmountField label={t("amount")} options={options} amount={amount} onChange={setAmount} unitWeight={unitWeight} />
        <FoodValues state={values} />
      </SheetForm>
      <WeightPrompt state={values} />
    </>
  );
}
