import type { DayTotals, MonthTotals } from "@panel/core/finance-store";

// Shapes the bank's monthly and daily totals for the income-versus-expenses card.

/** "2026-11" moved by whole months. */
export function addMonths(month: string, months: number): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const total = year * 12 + (number - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/**
 * The last `count` calendar months up to `current`, oldest first, with a zero
 * for a month without movements. Months before the first one with data are left
 * out, so a new account does not show a row of empty bars.
 */
export function monthsInRange(months: readonly MonthTotals[], current: string, count: number): MonthTotals[] {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const first = months.reduce<string | null>((min, m) => (min === null || m.month < min ? m.month : min), null);
  if (first === null) return [];
  const result: MonthTotals[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const month = addMonths(current, -i);
    if (month < first) continue;
    result.push(byMonth.get(month) ?? { month, income: 0, expenses: 0 });
  }
  return result;
}

export interface RunningTotal {
  day: string;
  income: number;
  expenses: number;
}

/** Income and expenses added up day by day from the 1st of the month to `today`. */
export function runningTotals(days: readonly DayTotals[], today: string): RunningTotal[] {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const result: RunningTotal[] = [];
  let income = 0;
  let expenses = 0;
  for (let n = 1; n <= Number(today.slice(8)); n++) {
    const day = `${today.slice(0, 8)}${String(n).padStart(2, "0")}`;
    income += byDay.get(day)?.income ?? 0;
    expenses += byDay.get(day)?.expenses ?? 0;
    result.push({ day, income: Math.round(income * 100) / 100, expenses: Math.round(expenses * 100) / 100 });
  }
  return result;
}

/**
 * The first month of the bank history is usually partial (history starts in
 * mid-month). Returns it, or null when the data reaches further back than the
 * 12 months on hand, in which case the oldest month shown is a full one.
 */
export function partialFirstMonth(months: readonly MonthTotals[], current: string): string | null {
  const first = months.reduce<string | null>((min, m) => (min === null || m.month < min ? m.month : min), null);
  return first !== null && first > addMonths(current, -11) ? first : null;
}

export interface CashFlowSummary {
  income: number;
  expenses: number;
  /** Income minus expenses: what was left, or (negative) how much more went out. */
  net: number;
  /** Per month, over complete months only; null when none of the months shown is complete. */
  averageIncome: number | null;
  averageExpenses: number | null;
}

/**
 * Totals over the months shown. Averages leave out the current month (not over
 * yet) and a partial first month of history, which would pull them down.
 */
export function summarize(months: readonly MonthTotals[], current: string, partialFirst: string | null): CashFlowSummary {
  const sum = (list: readonly MonthTotals[], key: "income" | "expenses") => list.reduce((total, m) => total + m[key], 0);
  const income = sum(months, "income");
  const expenses = sum(months, "expenses");
  const complete = months.filter((m) => m.month !== current && m.month !== partialFirst);
  return {
    income,
    expenses,
    net: income - expenses,
    averageIncome: complete.length ? sum(complete, "income") / complete.length : null,
    averageExpenses: complete.length ? sum(complete, "expenses") / complete.length : null,
  };
}
