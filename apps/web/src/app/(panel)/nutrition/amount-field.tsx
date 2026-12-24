"use client";

import { isCountUnit } from "@panel/core/nutrition";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { chosenOption, presetsFor, switchUnit, type AmountOption, type TypedAmount } from "./amounts";
import { optionAmountText, optionName, useNumber } from "./format";

/**
 * A number and its unit. Choosing another unit converts what was typed when that can be known
 * (1.5 kg -> 1500 g, 2 slices of 30 g -> 60 g); only units the food can be counted in are offered.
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
  usual,
  hideLabel = false,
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
  /** Shows quick choices, this amount among them. */
  usual?: TypedAmount;
  hideLabel?: boolean;
}) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  const id = useId();
  const option = chosenOption(options, amount.id);
  const typed = Number(amount.value);
  const grams = isCountUnit(option.unit) && option.grams && typed > 0 ? typed * option.grams : null;
  const notes = [grams !== null ? t("equalsGrams", { value: number(grams) }) : null, hint].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <label htmlFor={id} className={cn(hideLabel && "sr-only")}>
        {label}
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          required={required}
          autoFocus={autoFocus}
          value={amount.value}
          onChange={(event) => onChange({ value: event.target.value, id: option.id })}
          aria-describedby={notes.length > 0 ? `${id}-note` : undefined}
          dir="ltr"
        />
        <select
          aria-label={`${label}: ${t("unitChoice")}`}
          value={option.id}
          onChange={(event) => {
            const next = chosenOption(options, event.target.value);
            onChange({ value: switchUnit(amount.value, option, next, unitWeight), id: next.id });
          }}
          className="h-10 w-full min-w-0 cursor-pointer truncate rounded-lg border border-border bg-surface px-2 text-sm"
        >
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {item.servingKey && item.grams ? t("servingGrams", { label: optionName(t, item), value: number(item.grams) }) : optionName(t, item)}
            </option>
          ))}
        </select>
      </div>
      {notes.length > 0 && (
        <div id={`${id}-note`} className="flex flex-col gap-0.5 text-xs font-normal text-muted">
          {notes.map((note) => (
            <bdi key={note}>{note}</bdi>
          ))}
        </div>
      )}
      {usual && (
        <div className="flex flex-wrap gap-1.5">
          {presetsFor(option, usual).map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={typed === preset}
              onClick={() => onChange({ value: String(preset), id: option.id })}
              className={cn("max-w-full cursor-pointer truncate rounded-full border px-3 py-1 text-xs font-medium", typed === preset ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border text-muted hover:text-text")}
            >
              <bdi>{optionAmountText(t, preset, option)}</bdi>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
