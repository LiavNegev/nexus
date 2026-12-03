"use client";

import { useLocale } from "next-intl";
import { cn } from "./cn";

/**
 * The one money formatter (redesign brief §3.5). Intl lays the amount out for the language,
 * e.g. "₪1,234.50" in English and "1,234.50 ₪" in Hebrew. Two rules for decimals:
 * - `exact` (2 decimals): the net-worth figure, account balances, single transactions, tooltips;
 * - `whole` (no decimals): summaries, changes, chart axes and widgets.
 * With `signed`, a gain gets its "+" from Intl, so the sign is placed right in Hebrew too.
 */
export type MoneyPrecision = "exact" | "whole";

export function formatMoney(locale: string, amount: number, { currency = "ILS", precision = "exact", signed = false }: { currency?: string; precision?: MoneyPrecision; signed?: boolean } = {}) {
  const digits = precision === "exact" ? 2 : 0;
  try {
    // Hebrew output carries right-to-left marks (U+200F) that reorder the space and ₪ unpredictably
    // once the amount sits in its own left-to-right island (<Money>). Dropping them gives one look
    // everywhere: "49,000 ₪", "+2,700 ₪". The left-to-right mark before a sign stays.
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: signed ? "exceptZero" : "auto",
    })
      .format(amount)
      .replaceAll("\u200f", "");
  } catch {
    // An unknown currency code from a bank: plain number and code.
    return `${signed && amount > 0 ? "+" : ""}${amount.toFixed(digits)} ${currency}`;
  }
}

/** formatMoney with the page's language: `const money = useMoney("whole"); money(1200)`. */
export function useMoney(precision: MoneyPrecision = "exact", { signed = false }: { signed?: boolean } = {}) {
  const locale = useLocale();
  return (amount: number, currency = "ILS") => formatMoney(locale, amount, { currency, precision, signed });
}

/**
 * Shows a formatted amount the same way everywhere: in its own left-to-right island (so the sign
 * and ₪ never jump around inside Hebrew text), in the mono face with tabular figures.
 */
export function Money({ value, className, title }: { value: string; className?: string; title?: string }) {
  return (
    <bdi dir="ltr" title={title} className={cn("font-mono tabular-nums", className)}>
      {value}
    </bdi>
  );
}
