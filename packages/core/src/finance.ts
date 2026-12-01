import { createHash } from "node:crypto";
import type { FinanceAccountKind, FinanceProviderId } from "@panel/db/schema";

// Shared definitions for the finance module: which providers exist, what each
// needs to log in, and the provider-neutral shape a sync returns.

export interface ProviderField {
  name: string;
  /** Hidden while typing and never shown again. */
  secret: boolean;
}

export interface ProviderDefinition {
  id: FinanceProviderId;
  kind: FinanceAccountKind;
  fields: ProviderField[];
  /** Not proven against a real account yet. */
  experimental?: boolean;
}

const text = (name: string): ProviderField => ({ name, secret: false });
const secret = (name: string): ProviderField => ({ name, secret: true });

export const FINANCE_PROVIDERS: Record<FinanceProviderId, ProviderDefinition> = {
  yahav: { id: "yahav", kind: "bank", fields: [text("username"), text("nationalID"), secret("password")] },
  visaCal: { id: "visaCal", kind: "card", fields: [text("username"), secret("password")] },
  max: { id: "max", kind: "card", fields: [text("username"), secret("password")] },
  meitav: { id: "meitav", kind: "investment", fields: [text("username"), secret("password")], experimental: true },
};

export function isProviderId(value: string): value is FinanceProviderId {
  return value in FINANCE_PROVIDERS;
}

export type Credentials = Record<string, string>;

/** Checks that exactly the provider's fields are present and non-empty. */
export function validateCredentials(provider: FinanceProviderId, input: Record<string, unknown>): Credentials | null {
  const credentials: Credentials = {};
  for (const field of FINANCE_PROVIDERS[provider].fields) {
    const value = input[field.name];
    if (typeof value !== "string" || value.length === 0 || value.length > 200) return null;
    credentials[field.name] = value;
  }
  return credentials;
}

export interface FetchedTransaction {
  /** The provider's own reference number, when it has one. */
  identifier: string | null;
  date: Date;
  processedDate: Date | null;
  description: string;
  memo: string | null;
  /** Negative = money out. */
  amount: number;
  currency: string;
  originalAmount: number | null;
  originalCurrency: string | null;
  pending: boolean;
  installmentNumber: number | null;
  installmentTotal: number | null;
  providerCategory: string | null;
}

export interface FetchedAccount {
  externalId: string;
  currency: string;
  balance: number | null;
  transactions: FetchedTransaction[];
}

export type SyncErrorType = "invalid_credentials" | "change_password" | "blocked" | "timeout" | "otp_required" | "provider_error" | "unknown";

export type SyncResult = { ok: true; accounts: FetchedAccount[] } | { ok: false; errorType: SyncErrorType; message: string };

/**
 * Fingerprints for a batch of transactions of one account. Two purchases that
 * are identical in every field (same shop, same amount, same day) get different
 * keys by their order, so both are kept while a re-sync still matches them.
 */
export function transactionKeys(transactions: readonly FetchedTransaction[]): string[] {
  const seen = new Map<string, number>();
  return transactions.map((txn) => {
    const base = [
      txn.identifier ?? "",
      txn.date.toISOString().slice(0, 10),
      txn.amount.toFixed(2),
      txn.description.trim(),
      txn.installmentNumber ?? "",
    ].join("|");
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return createHash("sha256").update(`${base}|${occurrence}`).digest("hex").slice(0, 32);
  });
}

// ----- balance history and net worth -----

const ISRAEL_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" });

/** The calendar day in Israel at this moment, as "2026-11-16". */
export function israelDay(moment: Date): string {
  return ISRAEL_DAY.format(moment);
}

/** "2026-11-16" moved by whole days. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const cents = (value: number) => Math.round(value * 100) / 100;

export interface DayBalance {
  day: string;
  balance: number;
}

/**
 * End-of-day balances worked back from a known balance through the transactions:
 * the balance at the end of a day is the known balance minus everything that
 * happened after that day. Covers `fromDay` up to the day before `anchorDay`,
 * oldest first.
 *
 * @param dailyNet       The sum of the account's transactions per day in Israel.
 * @param includesLater  The known balance also contains rows dated after its day
 *                       (a statement can list a value-dated charge ahead of time).
 */
export function reconstructBalances(
  anchor: number,
  anchorDay: string,
  dailyNet: ReadonlyMap<string, number>,
  fromDay: string,
  includesLater = false,
): DayBalance[] {
  let balance = anchor - (dailyNet.get(anchorDay) ?? 0);
  if (includesLater) {
    for (const [day, net] of dailyNet) if (day > anchorDay) balance -= net;
  }
  balance = cents(balance);
  const result: DayBalance[] = [];
  for (let day = addDays(anchorDay, -1); day >= fromDay; day = addDays(day, -1)) {
    result.push({ day, balance });
    balance = cents(balance - (dailyNet.get(day) ?? 0));
  }
  return result.reverse();
}

/**
 * Every day without a reported balance, from the first transaction to today,
 * each worked back from the nearest later reported balance. Run on every sync,
 * so a transaction that arrives late corrects the days before it.
 *
 * @param reported  The account's reported balances, today's included.
 * @param firstDay  The day of the account's first transaction, if any.
 */
export function deriveMissingDays(reported: readonly DayBalance[], today: string, dailyNet: ReadonlyMap<string, number>, firstDay: string | undefined): DayBalance[] {
  const anchors = [...reported].sort((a, b) => a.day.localeCompare(b.day));
  const result: DayBalance[] = [];
  let from = firstDay;
  for (const anchor of anchors) {
    if (from !== undefined && from < anchor.day) {
      result.push(...reconstructBalances(anchor.balance, anchor.day, dailyNet, from, anchor.day === today));
    }
    from = addDays(anchor.day, 1);
  }
  return result;
}

export interface BalanceSnapshot {
  accountId: string;
  day: string;
  balance: number;
}

export interface NetWorthPoint {
  day: string;
  /** Everything with a positive balance: bank money, investments, a card in credit. */
  assets: number;
  /** As a positive number: overdrafts and upcoming card charges. */
  liabilities: number;
  net: number;
}

/**
 * One point per day from the first snapshot to today. Each account keeps its
 * last known balance until a newer one arrives. Before its first known balance
 * an account counts with that first balance: an account connected later (a card
 * recorded only from now on) must not look like a sudden loss or gain.
 */
export function buildNetWorthSeries(snapshots: readonly BalanceSnapshot[], today: string): NetWorthPoint[] {
  if (snapshots.length === 0) return [];
  const byAccount = new Map<string, BalanceSnapshot[]>();
  for (const snapshot of snapshots) {
    const list = byAccount.get(snapshot.accountId) ?? [];
    list.push(snapshot);
    byAccount.set(snapshot.accountId, list);
  }
  const accounts = [...byAccount.values()].map((list) => {
    const sorted = list.sort((a, b) => a.day.localeCompare(b.day));
    return { list: sorted, next: 0, value: sorted[0]!.balance };
  });
  const first = snapshots.reduce((min, s) => (s.day < min ? s.day : min), snapshots[0]!.day);

  const points: NetWorthPoint[] = [];
  for (let day = first; day <= today; day = addDays(day, 1)) {
    let assets = 0;
    let liabilities = 0;
    for (const account of accounts) {
      while (account.next < account.list.length && account.list[account.next]!.day <= day) {
        account.value = account.list[account.next]!.balance;
        account.next++;
      }
      if (account.value >= 0) assets += account.value;
      else liabilities -= account.value;
    }
    points.push({ day, assets: cents(assets), liabilities: cents(liabilities), net: cents(assets - liabilities) });
  }
  return points;
}

/** How far back a sync fetches: a year the first time, then enough to catch late changes. */
export function syncStartDate(lastSuccessAt: Date | null, now: Date): Date {
  const days = lastSuccessAt ? 45 : 365;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}
