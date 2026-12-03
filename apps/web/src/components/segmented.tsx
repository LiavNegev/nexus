"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";

/**
 * The pill-shaped choice control used across the app (nutrition, shopping): one option is
 * selected (grey pill, not orange: selection inside a form is not "the spark"), the others are muted.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span id={labelId}>{label}</span>
      <div className="flex flex-wrap gap-1 self-start rounded-3xl border border-border bg-surface p-0.5" role="radiogroup" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn("glow cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60", value === option.value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
