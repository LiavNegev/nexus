"use client";

import type { FinanceSummaryData } from "@panel/core/spaces/widgets";
import { useLocale, useTranslations } from "next-intl";
import type { WidgetProps } from "./types";
import { WidgetFrame } from "./widget-frame";

export function FinanceWidget({ title, data, href }: WidgetProps<FinanceSummaryData>) {
  const t = useTranslations("widgets.finance");
  const tf = useTranslations("finance");
  const locale = useLocale();
  const money = (value: number, currency = "ILS") => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  const rows = [
    { label: t("cardSpending"), value: data.month.cardSpending },
    { label: t("bankIncome"), value: data.month.bankIncome },
    { label: t("bankExpenses"), value: data.month.bankExpenses },
  ];
  return (
    <WidgetFrame title={title} href={href}>
      <div className="flex flex-col gap-2">
        {data.balances.length === 0 ? (
          <p className="text-muted">{t("noAccounts")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.balances.map((group) => (
              <li key={`${group.kind}:${group.currency}`} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">
                  {tf(`kind.${group.kind}`)} <span className="text-xs text-muted">· {t("accounts", { count: group.accounts })}</span>
                </span>
                <span className="font-semibold tabular-nums" dir="ltr">{money(group.total, group.currency)}</span>
              </li>
            ))}
          </ul>
        )}
        <dl className="flex flex-col gap-0.5 border-t border-border pt-2 text-xs">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-2">
              <dt className="text-muted">{row.label}</dt>
              <dd className="font-medium tabular-nums" dir="ltr">{money(row.value)}</dd>
            </div>
          ))}
        </dl>
        {data.balancesAt && <p className="text-xs text-muted">{t("asOf", { time: new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(data.balancesAt)) })}</p>}
      </div>
    </WidgetFrame>
  );
}
