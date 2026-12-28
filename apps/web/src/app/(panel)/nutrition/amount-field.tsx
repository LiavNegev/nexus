"use client";

import { isCountUnit } from "@panel/core/nutrition";
import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Input } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { chosenOption, quickFor, stepAmount, stepsFor, switchUnit, type AmountOption, type TypedAmount } from "./amounts";
import { optionAmountText, optionName, useNumber } from "./format";

/**
 * A number and its unit. Choosing another unit converts what was typed when that can be known
 * (1.5 kg -> 1500 g, 2 slices of 30 g -> 60 g); only units the food can be counted in are offered.
 * `large` is the quantity picker: plus and minus with their step, and quick amounts apart from them.
 */
export function AmountField({
  label,
  options,
  amount,
  onChange,
  unitWeight = null,
  required = true,
  autoFocus = false,
  hint,
  hideLabel = false,
  large = false,
  usual,
  quickExtra,
}: {
  label: string;
  options: readonly AmountOption[];
  amount: TypedAmount;
  onChange: (amount: TypedAmount) => void;
  /** Weight of one unit when the options do not carry it. */
  unitWeight?: number | null;
  required?: boolean;
  autoFocus?: boolean;
  hint?: string | null;
  hideLabel?: boolean;
  large?: boolean;
  /** Large only: the food's usual amount, one of the quick ones. */
  usual?: TypedAmount;
  /** Large only: one more quick choice, under the others. */
  quickExtra?: ReactNode;
}) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const id = useId();
  const option = chosenOption(options, amount.id);
  const typed = Number(amount.value);
  const grams = isCountUnit(option.unit) && option.grams && typed > 0 ? typed * option.grams : null;
  const notes = [grams !== null ? t("equalsGrams", { value: number(grams) }) : null, hint].filter(Boolean);
  const setValue = (value: string) => onChange({ value, id: option.id });

  const input = (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      required={required}
      autoFocus={autoFocus}
      value={amount.value}
      onChange={(event) => setValue(event.target.value)}
      aria-describedby={notes.length > 0 ? `${id}-note` : undefined}
      dir="ltr"
      // The browser's own small arrows would sit next to the large buttons.
      className={cn("h-11", large && "h-14 [appearance:textfield] px-1 text-center font-mono text-2xl font-bold tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none")}
    />
  );
  const select = (
    <select
      aria-label={`${label}: ${t("unitChoice")}`}
      value={option.id}
      onChange={(event) => {
        const next = chosenOption(options, event.target.value);
        onChange({ value: switchUnit(amount.value, option, next, unitWeight), id: next.id });
      }}
      className={cn("h-11 w-full min-w-0 cursor-pointer truncate rounded-lg border border-border bg-surface px-2 text-sm", large && "text-center font-medium")}
    >
      {options.map((item) => (
        <option key={item.id} value={item.id}>
          {item.servingKey && item.grams ? t("servingGrams", { label: optionName(t, item), value: number(item.grams) }) : optionName(t, item)}
        </option>
      ))}
    </select>
  );
  const noteLines = notes.length > 0 && (
    <div id={`${id}-note`} className={cn("flex flex-col gap-0.5 text-xs font-normal text-muted", large && "text-center")}>
      {notes.map((note) => (
        <bdi key={note}>{note}</bdi>
      ))}
    </div>
  );

  if (large) {
    return (
      <div className="flex min-w-0 flex-col gap-5 text-sm font-medium">
        <Stepper option={option} value={amount.value} onChange={setValue}>
          <label htmlFor={id} className="sr-only">
            {label}
          </label>
          {input}
        </Stepper>
        <div className="-mt-2 flex flex-col gap-1.5">
          {options.length > 1 ? select : <p className="text-center text-muted">{optionName(t, option)}</p>}
          {noteLines}
        </div>
        <div className="flex flex-col gap-2">
          <span id={`${id}-quick`}>{t("quickAmounts")}</span>
          <div role="group" aria-labelledby={`${id}-quick`} className="flex flex-wrap gap-2">
            {quickFor(option, usual).map((quick) => (
              <button
                key={quick}
                type="button"
                aria-pressed={typed === quick}
                aria-label={optionAmountText(t, quick, option)}
                onClick={() => setValue(String(quick))}
                className={cn("h-11 min-w-0 flex-1 basis-14 cursor-pointer truncate glow rounded-lg border px-1 font-medium transition", typed === quick ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border bg-surface hover:bg-surface-2")}
              >
                <bdi>{isCountUnit(option.unit) ? quick : optionAmountText(t, quick, option)}</bdi>
              </button>
            ))}
          </div>
          {quickExtra}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <label htmlFor={id} className={cn(hideLabel && "sr-only")}>
        {label}
      </label>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        {input}
        {select}
      </div>
      {noteLines}
    </div>
  );
}

const ROUND = "inline-flex size-14 shrink-0 cursor-pointer glow items-center justify-center rounded-2xl border border-border bg-surface transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-50";

/** Large minus and plus around the number, and what one tap changes it by (remembered on this device). */
function Stepper({ option, value, onChange, children }: { option: AmountOption; value: string; onChange: (value: string) => void; children: ReactNode }) {
  const t = useTranslations("nutrition");
  const labelId = useId();
  const { family, steps, first } = stepsFor(option.unit);
  const [step, setStep] = useRemembered<number>(`nutrition.step.${family}`, first, steps);
  const less = stepAmount(value, step, -1);
  const more = stepAmount(value, step, 1);
  const by = optionAmountText(t, step, option);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-surface-2 p-3">
      <div className="flex items-center gap-2">
        <button type="button" className={ROUND} disabled={less === null} aria-label={t("step.less", { amount: by })} onClick={() => less !== null && onChange(less)}>
          <Minus aria-hidden className="size-6" />
        </button>
        <div className="min-w-0 flex-1">{children}</div>
        <button type="button" className={ROUND} disabled={more === null} aria-label={t("step.more", { amount: by })} onClick={() => more !== null && onChange(more)}>
          <Plus aria-hidden className="size-6" />
        </button>
      </div>
      <div className="flex flex-col gap-1">
        <span id={labelId} className="text-center text-xs font-normal text-muted">
          {t("step.label")}
        </span>
        <div role="radiogroup" aria-labelledby={labelId} className="flex gap-1">
          {steps.map((item) => (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={step === item}
              aria-label={optionAmountText(t, item, option)}
              onClick={() => setStep(item)}
              className={cn("h-11 min-w-0 flex-1 cursor-pointer glow rounded-lg font-mono text-sm tabular-nums transition", step === item ? "bg-surface font-bold text-text ring-1 ring-muted" : "text-muted hover:text-text")}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
