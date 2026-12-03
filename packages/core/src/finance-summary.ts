import type { Database } from "@panel/db";
import type { FinanceAccountKind } from "@panel/db/schema";
import { israelDay } from "./finance";
import { listAccounts, monthlyTotals } from "./finance-store";

// Shared by the finance widget and the finance brief, so both show the same numbers.

export interface FinanceBalanceGroup {
  kind: FinanceAccountKind;
  currency: string;
  /** Sum of the balances of this kind and currency (accounts without a balance count as 0). */
  total: number;
  accounts: number;
}

export interface FinanceSummaryData {
  balances: FinanceBalanceGroup[];
  /** Money in/out this calendar month in Israel, shekels only. */
  month: { month: string; cardSpending: number; bankIncome: number; bankExpenses: number };
  /** The most recent balance reading, ISO date-time, or null. */
  balancesAt: string | null;
}

export async function getFinanceSummary(db: Database, ownerId: string): Promise<FinanceSummaryData> {
  const [accounts, card, bank] = await Promise.all([listAccounts(db, ownerId), monthlyTotals(db, ownerId, "card", 1), monthlyTotals(db, ownerId, "bank", 1)]);
  const groups = new Map<string, FinanceBalanceGroup>();
  let balancesAt: string | null = null;
  for (const a of accounts) {
    const key = `${a.kind}:${a.currency}`;
    const group = groups.get(key) ?? { kind: a.kind, currency: a.currency, total: 0, accounts: 0 };
    group.total += a.balance ?? 0;
    group.accounts += 1;
    groups.set(key, group);
    if (a.balanceAt && (!balancesAt || a.balanceAt > balancesAt)) balancesAt = a.balanceAt;
  }
  const month = israelDay(new Date()).slice(0, 7);
  const cardNow = card.find((m) => m.month === month);
  const bankNow = bank.find((m) => m.month === month);
  return {
    balances: [...groups.values()],
    month: { month, cardSpending: cardNow?.expenses ?? 0, bankIncome: bankNow?.income ?? 0, bankExpenses: bankNow?.expenses ?? 0 },
    balancesAt,
  };
}

