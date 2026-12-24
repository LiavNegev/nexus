"use client";

import type { SavedMealView } from "@panel/core/nutrition-meals";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { EmojiPicker } from "@/components/emoji";
import { Button, Input } from "@/components/ui";
import { AmountField } from "./amount-field";
import { useBaseFoods } from "./base-food-cache";
import { FoodPicker } from "./food-picker";
import { useLang } from "./format";
import type { Loggable } from "./loggable";
import { amountOf, itemsOf, mealItemInputs, portionTotals, type DraftItem } from "./meal-items";
import { BackButton, ErrorText, IconButton, Modal, OffAttribution, Totals } from "./parts";
import { useFoodSearch } from "./use-food-search";
import type { MutationError, Nutrition } from "./use-nutrition";

const MAX_ITEMS = 60;

/** Builds or edits a saved meal from foods found with the same search as logging. */
export function MealDialog({ nutrition, meal, onClose }: { nutrition: Nutrition; meal: SavedMealView | null; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const lang = useLang();
  const titleId = useId();
  const [name, setName] = useState(meal?.name ?? "");
  const [emoji, setEmoji] = useState<string | null>(meal?.emoji ?? null);
  const [portions, setPortions] = useState(String(meal?.portions ?? 1));
  const [favorite, setFavorite] = useState(meal?.favorite ?? false);
  // Edits are kept apart from the saved items, which gain more units once their foods arrive.
  const [added, setAdded] = useState<DraftItem[]>([]);
  const [changed, setChanged] = useState<Record<number, DraftItem["amount"]>>({});
  const [removed, setRemoved] = useState<readonly number[]>([]);
  const [picking, setPicking] = useState(false);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const search = useFoodSearch(nutrition.instanceId);
  const bases = useBaseFoods(meal?.items.map((item) => item.baseFoodId) ?? [], nutrition.instanceId);

  const savedCount = meal?.items.length ?? 0;
  const items = [...(meal ? itemsOf(meal, nutrition.data.foods, bases, lang) : []), ...added].filter((item) => !removed.includes(item.key)).map((item) => ({ ...item, amount: changed[item.key] ?? null }));
  const count = Number(portions);
  const inputs = mealItemInputs(items);
  const valid = name.trim().length > 0 && count > 0 && count <= 1000 && inputs !== null && inputs.length > 0;

  const add = (food: Loggable) => {
    const key = savedCount + added.length;
    setAdded([...added, { key, food, amount: null }]);
    setFocusKey(key);
    setPicking(false);
    search.setQuery("");
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const result = await nutrition.mealRequest(meal ? "PUT" : "POST", meal ? `/${meal.id}` : "", { name: name.trim(), emoji: emoji ?? guessItemEmoji(name), portions: count, favorite, items: inputs });
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };

  return (
    <Modal labelledBy={titleId} onClose={onClose} className="flex max-h-[min(90dvh,48rem)] w-[min(94vw,30rem)] flex-col p-0">
      <h2 id={titleId} className="shrink-0 border-b border-border px-5 py-4 text-lg font-semibold">
        {picking ? t("saved.addItem") : meal ? t("saved.edit") : t("saved.new")}
      </h2>
      {picking ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
          <BackButton label={t("saved.backToMeal")} onClick={() => setPicking(false)} />
          <FoodPicker nutrition={nutrition} search={search} onPick={add} />
        </div>
      ) : (
        <form method="post" onSubmit={submit} className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5">
          <div className="flex items-end gap-2">
            <div className="flex flex-col gap-1.5 text-sm font-medium">
              <span aria-hidden>{t("foods.emoji")}</span>
              <EmojiPicker value={emoji} automatic={guessItemEmoji(name)} label={t("foods.emoji")} onChange={setEmoji} className="size-10 border border-border" />
            </div>
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
              {t("saved.mealName")}
              <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} dir="auto" />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("saved.portions")}
            <Input type="number" inputMode="decimal" min="0" max="1000" step="any" required value={portions} onChange={(event) => setPortions(event.target.value)} dir="ltr" />
            <span className="text-xs font-normal text-muted">{t("saved.portionsHint")}</span>
          </label>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t("saved.items")}</h3>
            {items.length === 0 ? (
              <p className="text-sm text-muted">{t("saved.noItems")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border px-3">
                {items.map((item) => (
                  <li key={item.key} className="flex flex-col gap-1.5 py-2">
                    <div className="flex items-center gap-2">
                      <span className="emoji text-xl" aria-hidden>
                        {item.food.emoji ?? "🍽️"}
                      </span>
                      <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium wrap-anywhere" title={item.food.name}>
                        <bdi>{item.food.name}</bdi>
                      </span>
                      <IconButton label={t("saved.removeItem", { name: item.food.name })} onClick={() => setRemoved([...removed, item.key])}>
                        <X aria-hidden className="size-4" />
                      </IconButton>
                    </div>
                    <AmountField
                      hideLabel
                      label={`${t("amount")}: ${item.food.name}`}
                      options={item.food.options}
                      amount={amountOf(item)}
                      onChange={(amount) => setChanged({ ...changed, [item.key]: amount })}
                      unitWeight={item.food.unitWeight}
                      autoFocus={item.key === focusKey}
                    />
                  </li>
                ))}
              </ul>
            )}
            <Button type="button" variant="outline" disabled={items.length >= MAX_ITEMS} onClick={() => setPicking(true)}>
              <Plus aria-hidden className="size-4" />
              {t("saved.addItem")}
            </Button>
          </section>
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-medium">{t("saved.perPortion")}</h3>
            <Totals totals={items.length > 0 ? portionTotals(items, count) : null} />
          </section>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-4 accent-[var(--accent)]" />
            {t("foods.favorite")}
          </label>
          {items.some((item) => item.food.base?.source === "off") && <OffAttribution />}
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {t("save")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
