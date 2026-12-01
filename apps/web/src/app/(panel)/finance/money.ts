"use client";

import { useLocale } from "next-intl";

/**
 * Formats an amount in the panel's language, e.g. "₪1,234.50". With `signed`,
 * a gain gets its "+" from Intl itself, which places it correctly in Hebrew too.
 */
export function useMoney(maximumFractionDigits = 2, { signed = false }: { signed?: boolean } = {}) {
  const locale = useLocale();
  return (amount: number, currency = "ILS") => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits, signDisplay: signed ? "exceptZero" : "auto" }).format(amount);
    } catch {
      return `${signed && amount > 0 ? "+" : ""}${amount.toFixed(maximumFractionDigits)} ${currency}`;
    }
  };
}
