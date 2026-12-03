"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import type { MutationError, Nutrition } from "./use-nutrition";

const KEYS = ["calories", "protein", "carbs", "fat"] as const;

export function GoalsDialog({ nutrition, onClose }: { nutrition: Nutrition; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const opened = useRef(false);
  const goals = nutrition.data.goals;
  const [values, setValues] = useState<Record<(typeof KEYS)[number], string>>(() => ({
    calories: goals?.calories ? String(goals.calories) : "",
    protein: goals?.protein ? String(goals.protein) : "",
    carbs: goals?.carbs ? String(goals.carbs) : "",
    fat: goals?.fat ? String(goals.fat) : "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };

  // Protein, carbs and fat goals give a calorie total; offered when calories are empty.
  const fromMacros = Math.round(Number(values.protein || 0) * 4 + Number(values.carbs || 0) * 4 + Number(values.fat || 0) * 9);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parse = (value: string) => (value.trim() === "" ? null : Math.round(Number(value)));
    setBusy(true);
    const result = await nutrition.mutate("PUT", "/goals", {
      calories: parse(values.calories),
      protein: parse(values.protein),
      carbs: parse(values.carbs),
      fat: parse(values.fat),
    });
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };

  return (
    <dialog
      ref={attach}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[min(92vw,24rem)] rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-1 text-lg font-semibold">{t("goals.title")}</h2>
      <p className="mb-4 text-sm text-muted">{t("goals.hint")}</p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          {KEYS.map((key) => (
            <label key={key} className="flex flex-col gap-1.5 text-sm font-medium">
              {key === "calories" ? t("goals.calories") : `${t(`macros.${key}`)} (${t("gramsShort")})`}
              <Input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={values[key]}
                onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                dir="ltr"
              />
            </label>
          ))}
        </div>
        {!values.calories && fromMacros > 0 && (
          <button type="button" className="cursor-pointer self-start text-sm font-medium text-text underline underline-offset-4" onClick={() => setValues({ ...values, calories: String(fromMacros) })}>
            {t("goals.useMacros", { value: fromMacros })}
          </button>
        )}
        {error && <p className="text-sm text-danger">{t(`errors.${error}`)}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {t("save")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
