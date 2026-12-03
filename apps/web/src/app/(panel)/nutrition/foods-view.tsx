"use client";

import type { FoodView } from "@panel/core/nutrition-store";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { FoodUnit } from "@panel/db/schema";
import { Plus, Star, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";
import { EmojiPicker } from "@/components/emoji";
import { Button, Card, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { unitName } from "./day-view";
import { useNumber } from "./format";
import type { MutationError, Nutrition } from "./use-nutrition";

export function FoodsView({ nutrition }: { nutrition: Nutrition }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const [editing, setEditing] = useState<FoodView | "new" | null>(null);
  const foods = nutrition.data.foods;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t("foods.hint")}</p>
        {!nutrition.readOnly && (
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden className="size-4" />
            {t("foods.new")}
          </Button>
        )}
      </div>
      {foods.length === 0 ? (
        <Card className="text-sm text-muted">{t("foods.empty")}</Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {foods.map((food) => (
              <li key={food.id}>
                <button type="button" onClick={() => !nutrition.readOnly && setEditing(food)} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-start hover:bg-surface-2">
                  <span className="emoji w-6 text-center text-xl" aria-hidden>
                    {food.emoji ?? "🍽️"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate font-medium">
                      {food.name}
                      {food.favorite && <Star aria-label={t("foods.favorite")} className="size-3.5 fill-warning text-warning" />}
                    </span>
                    <span className="block text-xs text-muted">
                      {t("kcal", { value: Math.round(food.calories) })} {food.unit === "unit" ? unitName(t, food.unit, food.unitLabel) : t(`units.per100_${food.unit}`)} ·{" "}
                      {t("macroLine", { protein: number(food.protein), carbs: number(food.carbs), fat: number(food.fat) })}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && <FoodDialog nutrition={nutrition} food={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const UNITS: FoodUnit[] = ["g", "ml", "unit"];

function FoodDialog({ nutrition, food, onClose }: { nutrition: Nutrition; food: FoodView | null; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const opened = useRef(false);
  const [name, setName] = useState(food?.name ?? "");
  const [emoji, setEmoji] = useState<string | null>(food?.emoji ?? null);
  const [unit, setUnit] = useState<FoodUnit>(food?.unit ?? "g");
  const [unitLabel, setUnitLabel] = useState(food?.unitLabel ?? "");
  const [serving, setServing] = useState(String(food?.serving ?? 100));
  const [values, setValues] = useState({
    calories: food ? String(food.calories) : "",
    protein: food ? String(food.protein) : "",
    carbs: food ? String(food.carbs) : "",
    fat: food ? String(food.fat) : "",
  });
  const [favorite, setFavorite] = useState(food?.favorite ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const unitLabelId = useId();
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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const num = (value: string) => (value.trim() === "" ? 0 : Number(value));
    const body = {
      name: name.trim(),
      emoji: emoji ?? guessItemEmoji(name),
      unit,
      unitLabel: unit === "unit" ? unitLabel.trim() || null : null,
      serving: Number(serving),
      calories: num(values.calories),
      protein: num(values.protein),
      carbs: num(values.carbs),
      fat: num(values.fat),
      favorite,
    };
    void run(food ? nutrition.mutate("PATCH", `/foods/${food.id}`, body) : nutrition.mutate("POST", "/foods", body));
  };
  const basis = unit === "unit" ? t("perUnit") : t(`units.per100_${unit}`);

  return (
    <dialog
      ref={attach}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto max-h-[90vh] w-[min(94vw,26rem)] overflow-y-auto rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-4 text-lg font-semibold">{food ? t("foods.edit") : t("foods.new")}</h2>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <span aria-hidden>{t("foods.emoji")}</span>
            <EmojiPicker value={emoji} automatic={guessItemEmoji(name)} label={t("foods.emoji")} onChange={setEmoji} className="size-10 border border-border" />
          </div>
          <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("foodName")}
            <Input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
          </label>
        </div>
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span id={unitLabelId}>{t("foods.countedBy")}</span>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface p-0.5" role="radiogroup" aria-labelledby={unitLabelId}>
            {UNITS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={unit === option}
                onClick={() => {
                  setUnit(option);
                  if (option === "unit" && Number(serving) >= 10) setServing("1");
                  if (option !== "unit" && Number(serving) < 10) setServing("100");
                }}
                className={cn("cursor-pointer rounded-md py-1.5 text-xs font-medium", unit === option ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
              >
                {t(`foods.unitOption.${option}`)}
              </button>
            ))}
          </div>
        </div>
        {unit === "unit" && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("foods.unitLabel")}
            <Input value={unitLabel} onChange={(event) => setUnitLabel(event.target.value)} maxLength={30} placeholder={t("foods.unitLabelPlaceholder")} />
          </label>
        )}
        <p className="-mb-2 text-sm font-medium">{t("foods.valuesFor", { basis })}</p>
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
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("foods.serving", { unit: unitName(t, unit, unitLabel.trim() || null) })}
          <Input type="number" inputMode="decimal" min="0" step="any" required value={serving} onChange={(event) => setServing(event.target.value)} dir="ltr" />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-4 accent-[var(--accent)]" />
          {t("foods.favorite")}
        </label>
        {error && <p className="text-sm text-danger">{t(`errors.${error}`)}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          {food ? (
            <Button type="button" variant="ghost" className="text-danger" disabled={busy} onClick={() => (confirmDelete ? void run(nutrition.mutate("DELETE", `/foods/${food.id}`)) : setConfirmDelete(true))}>
              <Trash2 aria-hidden className="size-4" />
              {confirmDelete ? t("confirmDelete") : t("delete")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !name.trim() || !(Number(serving) > 0)}>
              {t("save")}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
