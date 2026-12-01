import "server-only";
import { israelDay } from "@panel/core/finance";
import {
  dailyTotals,
  listAccounts,
  listConnections,
  monthlyTotals,
  type AccountView,
  type ConnectionView,
  type DayTotals,
  type MonthTotals,
} from "@panel/core/finance-store";
import { getDb } from "@panel/db";

export interface FinanceState {
  connections: ConnectionView[];
  accounts: AccountView[];
  /** Per calendar month, oldest first. Card spending and bank movements are kept apart
   *  because a card bill also appears as one bank debit. */
  cardMonths: MonthTotals[];
  /** The last 12 calendar months, this one included. */
  bankMonths: MonthTotals[];
  /** Each day of this calendar month so far that had bank movements. */
  bankDays: DayTotals[];
  /** Today in Israel, "2026-11-18", the day the totals above were cut at. The page
   *  uses it instead of its own clock, so a page left open past midnight stays in step. */
  today: string;
}

export async function getFinanceState(userId: string): Promise<FinanceState> {
  const db = getDb();
  const today = israelDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  const [connections, accounts, cardMonths, bankMonths, bankDays] = await Promise.all([
    listConnections(db, userId),
    listAccounts(db, userId),
    monthlyTotals(db, userId, "card", 6),
    monthlyTotals(db, userId, "bank", 12),
    dailyTotals(db, userId, "bank", monthStart),
  ]);
  return { connections, accounts, cardMonths, bankMonths, bankDays, today };
}
