import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { FinanceAccountKind, FinanceConnectionStatus, FinanceProviderId } from "@panel/db/schema";
import { and, asc, count, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  buildNetWorthSeries,
  deriveMissingDays,
  FINANCE_PROVIDERS,
  israelDay,
  transactionKeys,
  type Credentials,
  type NetWorthPoint,
  type SyncResult,
} from "./finance";

const {
  financeConnections: connections,
  financeAccounts: accounts,
  financeTransactions: transactions,
  financeSyncRuns: runs,
  financeBalanceSnapshots: snapshots,
} = schema;

type ConnectionRow = typeof connections.$inferSelect;

// ----- connections -----

export interface ConnectionView {
  id: string;
  provider: FinanceProviderId;
  label: string;
  status: FinanceConnectionStatus;
  lastErrorType: string | null;
  lastErrorMessage: string | null;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  autoSync: boolean;
}

// Deliberately has no credentials field: they never leave the server.
function toConnectionView(row: ConnectionRow): ConnectionView {
  return {
    id: row.id,
    provider: row.provider,
    label: row.label,
    status: row.status,
    lastErrorType: row.lastErrorType,
    lastErrorMessage: row.lastErrorMessage,
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
    autoSync: row.autoSync,
  };
}

export async function listConnections(db: Database, userId: string): Promise<ConnectionView[]> {
  const rows = await db.select().from(connections).where(eq(connections.userId, userId)).orderBy(asc(connections.createdAt));
  return rows.map(toConnectionView);
}

export async function createConnection(
  db: Database,
  userId: string,
  input: { provider: FinanceProviderId; label: string; credentials: Credentials },
): Promise<string> {
  const [row] = await db
    .insert(connections)
    .values({
      userId,
      provider: input.provider,
      label: input.label.trim(),
      credentialsEnc: encryptSecret(JSON.stringify(input.credentials)),
      // Sync right away so the user sees whether the login works.
      status: "queued",
      syncRequestedAt: new Date(),
    })
    .returning({ id: connections.id });
  return row!.id;
}

export async function updateConnection(
  db: Database,
  userId: string,
  id: string,
  patch: { label?: string; autoSync?: boolean; credentials?: Credentials },
): Promise<boolean> {
  const set: Partial<typeof connections.$inferInsert> = {};
  if (patch.label !== undefined) set.label = patch.label.trim();
  if (patch.autoSync !== undefined) set.autoSync = patch.autoSync;
  if (patch.credentials !== undefined) {
    set.credentialsEnc = encryptSecret(JSON.stringify(patch.credentials));
    // New credentials deserve a fresh attempt.
    set.status = "queued";
    set.syncRequestedAt = new Date();
    set.lastErrorType = null;
    set.lastErrorMessage = null;
  }
  if (Object.keys(set).length === 0) return true;
  const updated = await db
    .update(connections)
    .set(set)
    .where(and(eq(connections.id, id), eq(connections.userId, userId)))
    .returning({ id: connections.id });
  return updated.length > 0;
}

/** Removes the login and everything fetched through it. */
export async function deleteConnection(db: Database, userId: string, id: string): Promise<void> {
  await db.delete(connections).where(and(eq(connections.id, id), eq(connections.userId, userId)));
}

/** Asks the worker to sync one connection as soon as it can. */
export async function requestSync(db: Database, userId: string, id: string): Promise<boolean> {
  const updated = await db
    .update(connections)
    .set({ syncRequestedAt: new Date(), status: sql`case when ${connections.status} = 'syncing' then 'syncing' else 'queued' end` })
    .where(and(eq(connections.id, id), eq(connections.userId, userId)))
    .returning({ id: connections.id });
  return updated.length > 0;
}

// ----- worker side -----

/** Queues every connection that takes part in the scheduled sync. */
export async function requestScheduledSyncs(db: Database): Promise<number> {
  const updated = await db
    .update(connections)
    .set({ syncRequestedAt: new Date(), status: "queued" })
    .where(and(eq(connections.autoSync, true), sql`${connections.status} not in ('syncing', 'queued')`))
    .returning({ id: connections.id });
  return updated.length;
}

/** Takes the oldest queued connection and marks it as syncing. Null when the queue is empty. */
export async function claimNextSync(db: Database): Promise<ConnectionRow | null> {
  const result = await db.execute<{ id: string }>(sql`
    update finance_connections set status = 'syncing', sync_requested_at = null, last_sync_at = now()
    where id = (
      select id from finance_connections
      where sync_requested_at is not null and status <> 'syncing'
      order by sync_requested_at limit 1 for update skip locked
    ) returning id`);
  const id = result.rows[0]?.id;
  if (!id) return null;
  const [row] = await db.select().from(connections).where(eq(connections.id, id)).limit(1);
  return row ?? null;
}

/** After a worker restart nothing is really syncing any more: put interrupted syncs back in the queue. */
export async function requeueInterruptedSyncs(db: Database): Promise<void> {
  await db.update(connections).set({ status: "queued", syncRequestedAt: new Date() }).where(eq(connections.status, "syncing"));
}

export function readCredentials(connection: ConnectionRow): Credentials {
  return JSON.parse(decryptSecret(connection.credentialsEnc)) as Credentials;
}

/** Stores what a sync fetched (or why it failed). Returns the number of new transactions. */
export async function saveSyncResult(db: Database, connection: ConnectionRow, startedAt: Date, result: SyncResult): Promise<number> {
  const now = new Date();
  if (!result.ok) {
    await db
      .update(connections)
      .set({ status: "error", lastErrorType: result.errorType, lastErrorMessage: result.message.slice(0, 500) })
      .where(eq(connections.id, connection.id));
    await db.insert(runs).values({
      connectionId: connection.id,
      startedAt,
      finishedAt: now,
      ok: false,
      errorType: result.errorType,
      errorMessage: result.message.slice(0, 500),
    });
    return 0;
  }

  const kind = FINANCE_PROVIDERS[connection.provider].kind;
  let added = 0;
  await db.transaction(async (tx) => {
    for (const fetched of result.accounts) {
      const [account] = await tx
        .insert(accounts)
        .values({
          connectionId: connection.id,
          userId: connection.userId,
          kind,
          externalId: fetched.externalId,
          currency: fetched.currency,
          balance: fetched.balance,
          balanceAt: fetched.balance === null ? null : now,
        })
        .onConflictDoUpdate({
          target: [accounts.connectionId, accounts.externalId],
          set: {
            currency: fetched.currency,
            // A provider that stops reporting a balance does not erase the last known one.
            ...(fetched.balance === null ? {} : { balance: fetched.balance, balanceAt: now }),
          },
        })
        .returning({ id: accounts.id });
      const accountId = account!.id;

      const [before] = await tx.select({ value: count() }).from(transactions).where(and(eq(transactions.accountId, accountId), eq(transactions.pending, false)));
      // Pending charges change until they settle (amount, date): drop and re-read them each time.
      await tx.delete(transactions).where(and(eq(transactions.accountId, accountId), eq(transactions.pending, true)));

      const keys = transactionKeys(fetched.transactions);
      const rows = fetched.transactions.map((txn, index) => ({
        accountId,
        userId: connection.userId,
        externalKey: keys[index]!,
        date: txn.date,
        processedDate: txn.processedDate,
        description: txn.description,
        memo: txn.memo,
        amount: txn.amount,
        currency: txn.currency,
        originalAmount: txn.originalAmount,
        originalCurrency: txn.originalCurrency,
        pending: txn.pending,
        installmentNumber: txn.installmentNumber,
        installmentTotal: txn.installmentTotal,
        providerCategory: txn.providerCategory,
      }));
      for (let i = 0; i < rows.length; i += 500) {
        await tx
          .insert(transactions)
          .values(rows.slice(i, i + 500))
          .onConflictDoUpdate({
            target: [transactions.accountId, transactions.externalKey],
            set: {
              processedDate: sql`excluded.processed_date`,
              memo: sql`excluded.memo`,
              pending: sql`excluded.pending`,
              providerCategory: sql`excluded.provider_category`,
            },
          });
      }
      const [after] = await tx.select({ value: count() }).from(transactions).where(and(eq(transactions.accountId, accountId), eq(transactions.pending, false)));
      added += (after?.value ?? 0) - (before?.value ?? 0);

      if (fetched.balance !== null) {
        await recordBalance(tx, { accountId, userId: connection.userId, kind, balance: fetched.balance, now });
      }
    }
    await tx
      .update(connections)
      .set({ status: "ok", lastErrorType: null, lastErrorMessage: null, lastSuccessAt: now })
      .where(eq(connections.id, connection.id));
    await tx.insert(runs).values({
      connectionId: connection.id,
      startedAt,
      finishedAt: now,
      ok: true,
      accounts: result.accounts.length,
      newTransactions: Math.max(0, added),
    });
  });
  return Math.max(0, added);
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Stores today's balance as reported. For a bank account it also fills every
 * day without a reported balance, back to the first transaction, working back
 * from the nearest later reported balance through the transactions; a day with
 * a reported balance is never touched. Card balances are never worked back:
 * a card's balance is its next bill, which does not follow from its purchases.
 */
async function recordBalance(
  tx: Transaction,
  input: { accountId: string; userId: string; kind: FinanceAccountKind; balance: number; now: Date },
): Promise<void> {
  const today = israelDay(input.now);
  await tx
    .insert(snapshots)
    .values({ accountId: input.accountId, userId: input.userId, day: today, balance: input.balance, source: "reported", updatedAt: input.now })
    .onConflictDoUpdate({ target: [snapshots.accountId, snapshots.day], set: { balance: input.balance, source: "reported", updatedAt: input.now } });
  if (input.kind !== "bank") return;

  const reported = await tx
    .select({ day: snapshots.day, balance: snapshots.balance })
    .from(snapshots)
    .where(and(eq(snapshots.accountId, input.accountId), eq(snapshots.source, "reported")));
  const sums = await tx.execute<{ day: string; net: number }>(sql`
    select to_char(${transactions.date} at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') as day, sum(${transactions.amount}) as net
    from ${transactions}
    where ${transactions.accountId} = ${input.accountId} and not ${transactions.pending}
    group by 1`);
  const dailyNet = new Map(sums.rows.map((row) => [row.day, Number(row.net)]));
  const firstDay = [...dailyNet.keys()].sort()[0];
  const derived = deriveMissingDays(reported, today, dailyNet, firstDay);
  for (let i = 0; i < derived.length; i += 500) {
    await tx
      .insert(snapshots)
      .values(
        derived.slice(i, i + 500).map((point) => ({
          accountId: input.accountId,
          userId: input.userId,
          day: point.day,
          balance: point.balance,
          source: "derived" as const,
          updatedAt: input.now,
        })),
      )
      .onConflictDoUpdate({
        target: [snapshots.accountId, snapshots.day],
        set: { balance: sql`excluded.balance`, updatedAt: input.now },
        setWhere: eq(snapshots.source, "derived"),
      });
  }
}

/** Net worth per day, from the first known balance to today, in shekels only. */
export async function netWorthSeries(db: Database, userId: string): Promise<NetWorthPoint[]> {
  const rows = await db
    .select({ accountId: snapshots.accountId, day: snapshots.day, balance: snapshots.balance })
    .from(snapshots)
    .innerJoin(accounts, eq(snapshots.accountId, accounts.id))
    .where(and(eq(snapshots.userId, userId), eq(accounts.currency, "ILS")))
    .orderBy(asc(snapshots.day));
  return buildNetWorthSeries(rows, israelDay(new Date()));
}

// ----- reading -----

export interface AccountView {
  id: string;
  connectionId: string;
  connectionLabel: string;
  provider: FinanceProviderId;
  kind: FinanceAccountKind;
  externalId: string;
  currency: string;
  balance: number | null;
  balanceAt: string | null;
}

export async function listAccounts(db: Database, userId: string): Promise<AccountView[]> {
  const rows = await db
    .select({ account: accounts, label: connections.label, provider: connections.provider })
    .from(accounts)
    .innerJoin(connections, eq(accounts.connectionId, connections.id))
    .where(eq(accounts.userId, userId))
    .orderBy(asc(connections.createdAt), asc(accounts.externalId));
  return rows.map(({ account, label, provider }) => ({
    id: account.id,
    connectionId: account.connectionId,
    connectionLabel: label,
    provider,
    kind: account.kind,
    externalId: account.externalId,
    currency: account.currency,
    balance: account.balance,
    balanceAt: account.balanceAt?.toISOString() ?? null,
  }));
}

export interface TransactionView {
  id: string;
  accountId: string;
  date: string;
  processedDate: string | null;
  description: string;
  memo: string | null;
  amount: number;
  currency: string;
  originalAmount: number | null;
  originalCurrency: string | null;
  pending: boolean;
  installmentNumber: number | null;
  installmentTotal: number | null;
  providerCategory: string | null;
}

export interface TransactionQuery {
  accountId?: string;
  /** Text to find in the description or memo. */
  search?: string;
  /** Only transactions on or after / before these moments. */
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}

export async function listTransactions(db: Database, userId: string, query: TransactionQuery): Promise<{ items: TransactionView[]; total: number }> {
  const pattern = query.search ? `%${query.search.replace(/[%_\\]/g, "\\$&")}%` : null;
  const where = and(
    eq(transactions.userId, userId),
    query.accountId ? eq(transactions.accountId, query.accountId) : undefined,
    pattern ? or(ilike(transactions.description, pattern), ilike(transactions.memo, pattern)) : undefined,
    query.from ? gte(transactions.date, query.from) : undefined,
    query.to ? lt(transactions.date, query.to) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select().from(transactions).where(where).orderBy(desc(transactions.date), desc(transactions.id)).limit(query.limit).offset(query.offset),
    db.select({ value: count() }).from(transactions).where(where),
  ]);
  return {
    total: total?.value ?? 0,
    items: rows.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      date: row.date.toISOString(),
      processedDate: row.processedDate?.toISOString() ?? null,
      description: row.description,
      memo: row.memo,
      amount: row.amount,
      currency: row.currency,
      originalAmount: row.originalAmount,
      originalCurrency: row.originalCurrency,
      pending: row.pending,
      installmentNumber: row.installmentNumber,
      installmentTotal: row.installmentTotal,
      providerCategory: row.providerCategory,
    })),
  };
}

export interface MonthTotals {
  /** "2026-11" */
  month: string;
  income: number;
  expenses: number;
}

export interface DayTotals {
  /** "2026-11-16", the day in Israel. */
  day: string;
  income: number;
  expenses: number;
}

/** Money in and out per day in Israel for one kind of account, from `fromDay` on, in shekels only. */
export async function dailyTotals(db: Database, userId: string, kind: FinanceAccountKind, fromDay: string): Promise<DayTotals[]> {
  const result = await db.execute<{ day: string; income: number; expenses: number }>(sql`
    select to_char(t.date at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') as day,
           coalesce(sum(t.amount) filter (where t.amount > 0), 0) as income,
           coalesce(-sum(t.amount) filter (where t.amount < 0), 0) as expenses
    from finance_transactions t join finance_accounts a on a.id = t.account_id
    where t.user_id = ${userId} and a.kind = ${kind} and t.currency = 'ILS'
      and (t.date at time zone 'Asia/Jerusalem')::date >= ${fromDay}::date
    group by 1 order by 1`);
  return result.rows.map((row) => ({ day: row.day, income: Number(row.income), expenses: Number(row.expenses) }));
}

/** Money in and out per calendar month for one kind of account, in shekels only. */
export async function monthlyTotals(db: Database, userId: string, kind: FinanceAccountKind, months: number): Promise<MonthTotals[]> {
  const result = await db.execute<{ month: string; income: number; expenses: number }>(sql`
    select to_char(date_trunc('month', t.date at time zone 'Asia/Jerusalem'), 'YYYY-MM') as month,
           coalesce(sum(t.amount) filter (where t.amount > 0), 0) as income,
           coalesce(-sum(t.amount) filter (where t.amount < 0), 0) as expenses
    from finance_transactions t join finance_accounts a on a.id = t.account_id
    where t.user_id = ${userId} and a.kind = ${kind} and t.currency = 'ILS'
      -- Both sides in Israel's local time, so the oldest month keeps its 1st day.
      and (t.date at time zone 'Asia/Jerusalem') >= date_trunc('month', now() at time zone 'Asia/Jerusalem') - make_interval(months => ${months - 1})
    group by 1 order by 1`);
  return result.rows.map((row) => ({ month: row.month, income: Number(row.income), expenses: Number(row.expenses) }));
}
