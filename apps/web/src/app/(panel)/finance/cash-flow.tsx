"use client";

import type { DayTotals, MonthTotals } from "@panel/core/finance-store";
import { useLocale, useTranslations } from "next-intl";
import { BarChart, type BarGroup, type BarSeries } from "@/components/bar-chart";
import { LineChart, type ChartSeries } from "@/components/line-chart";
import { Card } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { monthsInRange, partialFirstMonth, runningTotals, summarize } from "./cash-flow-data";
import { Money, useMoney } from "@/lib/money";

// The same ranges and words as the net-worth chart on this page.
type Range = "1m" | "3m" | "1y" | "all";
const RANGES: Range[] = ["1m", "3m", "1y", "all"];
const MONTHS: Record<Exclude<Range, "1m" | "all">, number> = { "3m": 3, "1y": 12 };

/** How many calendar months from the first month with data up to this one, both included. */
function monthsSinceFirst(months: readonly MonthTotals[], current: string): number {
  const first = months.reduce((min, m) => (m.month < min ? m.month : min), current);
  const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  return index(current) - index(first) + 1;
}

/** Noon UTC keeps the day the same in every time zone the chart may be shown in. */
const toTime = (day: string) => Date.parse(`${day}T12:00:00Z`);

interface CashFlowProps {
  months: MonthTotals[];
  days: DayTotals[];
  cardMonths: MonthTotals[];
  /** Today in Israel, from the server, cut at the same moment as the totals. */
  today: string;
}

/**
 * Money into and out of the bank: this month as two running totals, or the
 * last 3 or 12 months as bars side by side, with the totals above.
 */
export function CashFlowCard({ months, days, cardMonths, today }: CashFlowProps) {
  const t = useTranslations("finance.cashFlow");
  const locale = useLocale();
  const wholeMoney = useMoney("whole");
  const signedWholeMoney = useMoney("whole", { signed: true });
  const money = useMoney();
  const signedMoney = useMoney("exact", { signed: true });
  const [range, setRange] = useRemembered<Range>("finance.cashflow.range", "3m", RANGES);

  if (months.length === 0) {
    return (
      <Card className="flex flex-col gap-1">
        <h2 className="text-sm font-medium text-muted">{t("title")}</h2>
        <p className="text-sm">{t("empty")}</p>
      </Card>
    );
  }

  const currentMonth = today.slice(0, 7);
  // Card purchases of this month reach the bank only with next month's bill.
  const cardThisMonth = cardMonths.find((m) => m.month === currentMonth)?.expenses ?? 0;
  const count = range === "all" ? monthsSinceFirst(months, currentMonth) : range === "1m" ? 1 : MONTHS[range];
  const shown = range === "1m" ? months.filter((m) => m.month === currentMonth) : monthsInRange(months, currentMonth, count);
  const summary = summarize(shown, currentMonth, partialFirstMonth(months, currentMonth));
  const quietMonth = range === "1m" && summary.income === 0 && summary.expenses === 0;
  const series: BarSeries[] = [
    { id: "income", label: t("income"), tone: "success" },
    { id: "expenses", label: t("expenses"), tone: "danger" },
  ];

  return (
    <Card className="glow flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="me-auto text-sm font-medium text-muted">{t("title")}</h2>
        <div className="flex rounded-full border border-border p-0.5" role="group" aria-label={t("range")}>
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={range === value}
              onClick={() => setRange(value)}
              className={cn(
                "cursor-pointer glow rounded-full px-2.5 py-1 text-xs font-medium transition",
                range === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
              )}
            >
              {t(`ranges.${value}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Whole shekels: three totals side by side must fit a phone. Exact amounts are in the tooltips. */}
      <dl className="grid grid-cols-3 gap-3">
        <Figure label={t("income")} value={wholeMoney(summary.income)} dot="bg-success" />
        <Figure label={t("expenses")} value={wholeMoney(summary.expenses)} dot="bg-danger" />
        <Figure
          label={summary.net >= 0 ? t("left") : t("over")}
          value={signedWholeMoney(summary.net)}
          className={summary.net >= 0 ? "text-success" : "text-danger"}
        />
      </dl>

      {quietMonth ? (
        <p className="py-6 text-center text-sm text-muted">{t("noMovements")}</p>
      ) : range === "1m" ? (
        <MonthChart
          days={days}
          today={today}
          label={t("title")}
          ariaLabel={t("monthAria", { income: wholeMoney(summary.income), expenses: wholeMoney(summary.expenses) })}
          incomeLabel={t("income")}
          expensesLabel={t("expenses")}
          format={wholeMoney}
        />
      ) : (
        <BarChart
          label={t("title")}
          groupHeading={t("month")}
          series={series}
          groups={shown.map((m): BarGroup => {
            const date = new Date(`${m.month}-15T12:00:00Z`);
            return {
              key: m.month,
              label: new Intl.DateTimeFormat(locale, { month: "short" }).format(date),
              title: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(date),
              values: [m.income, m.expenses],
            };
          })}
          formatValue={(value) => money(value)}
          formatAxis={(value) => wholeMoney(value)}
          footer={(group) => {
            const net = (group.values[0] ?? 0) - (group.values[1] ?? 0);
            return (
              <div className={cn("mt-0.5 border-t border-border pt-0.5 font-medium", net >= 0 ? "text-success" : "text-danger")}>
                {net >= 0 ? t("left") : t("over")}: <Money value={signedMoney(net)} />
              </div>
            );
          }}
        />
      )}

      <div className="flex flex-col gap-0.5 text-xs text-muted">
        {range !== "1m" && summary.averageIncome !== null && summary.averageExpenses !== null && (
          <p>{t("average", { income: wholeMoney(summary.averageIncome), expenses: wholeMoney(summary.averageExpenses) })}</p>
        )}
        {range === "1m" && cardThisMonth > 0 && <p>{t("cardsThisMonth", { amount: wholeMoney(cardThisMonth) })}</p>}
        <p>{t("note")}</p>
      </div>
    </Card>
  );
}

function Figure({ label, value, dot, className }: { label: string; value: string; dot?: string; className?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted">
        {dot && <span className={cn("size-2 shrink-0 rounded-full", dot)} />}
        <span className="truncate">{label}</span>
      </dt>
      <dd className={cn("text-base font-bold sm:text-xl", className)}>
        {/* truncate on the text itself, so an overlong amount ends in "…" rather than losing digits. */}
        <Money value={value} title={value} className="block truncate text-start" />
      </dd>
    </div>
  );
}

/** This month so far: income and expenses each as a running total that climbs day by day. */
function MonthChart({
  days,
  today,
  label,
  ariaLabel,
  incomeLabel,
  expensesLabel,
  format,
}: {
  days: DayTotals[];
  today: string;
  label: string;
  ariaLabel: string;
  incomeLabel: string;
  expensesLabel: string;
  format: (value: number) => string;
}) {
  const totals = runningTotals(days, today);
  // Both lines start from zero at the very start of the month, so even the 1st has a
  // line. That anchor is not a real day, so hovering skips it.
  const start = { t: Date.parse(`${today.slice(0, 8)}01T00:00:00Z`), v: 0, skipHover: true };
  const series: ChartSeries[] = [
    { id: "income", label: incomeLabel, tone: "success", area: true, points: [start, ...totals.map((d) => ({ t: toTime(d.day), v: d.income }))] },
    { id: "expenses", label: expensesLabel, tone: "danger", area: true, points: [start, ...totals.map((d) => ({ t: toTime(d.day), v: d.expenses }))] },
  ];
  // Running totals never go below zero: a zero-based axis, wide enough for money labels.
  return <LineChart label={label} ariaLabel={ariaLabel} series={series} formatValue={format} curve="smooth" daily min={0} axisWidth={64} height={200} />;
}
