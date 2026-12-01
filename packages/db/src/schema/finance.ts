import { boolean, date, doublePrecision, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export type FinanceProviderId = "yahav" | "visaCal" | "max" | "meitav";

/**
 * idle     - never synced
 * queued   - a sync was requested and is waiting for the worker
 * syncing  - the worker is logging in and fetching right now
 * ok       - the last sync succeeded
 * error    - the last sync failed (see lastErrorType / lastErrorMessage)
 */
export type FinanceConnectionStatus = "idle" | "queued" | "syncing" | "ok" | "error";

/** A login to one bank, card company or broker. Credentials are stored encrypted. */
export const financeConnections = pgTable(
  "finance_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").$type<FinanceProviderId>().notNull(),
    /** The user's own name for it, e.g. "Yahav - joint account". */
    label: text("label").notNull(),
    /** AES-256-GCM encrypted JSON of the login fields. Never sent back to the browser. */
    credentialsEnc: text("credentials_enc").notNull(),
    status: text("status").$type<FinanceConnectionStatus>().notNull().default("idle"),
    lastErrorType: text("last_error_type"),
    lastErrorMessage: text("last_error_message"),
    /** Set to ask the worker for a sync; cleared when the worker picks it up. */
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    /** Included in the scheduled twice-daily sync. */
    autoSync: boolean("auto_sync").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("finance_connections_user_idx").on(t.userId)],
);

export type FinanceAccountKind = "bank" | "card" | "investment";

export const financeAccounts = pgTable(
  "finance_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => financeConnections.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<FinanceAccountKind>().notNull(),
    /** Account or card number as the provider reports it. */
    externalId: text("external_id").notNull(),
    currency: text("currency").notNull().default("ILS"),
    /** Current balance where the provider reports one (bank accounts; not all cards). */
    balance: doublePrecision("balance"),
    balanceAt: timestamp("balance_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("finance_accounts_connection_external_idx").on(t.connectionId, t.externalId)],
);

export const financeTransactions = pgTable(
  "finance_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Stable fingerprint of the transaction, so re-syncing never creates duplicates. */
    externalKey: text("external_key").notNull(),
    /** When the purchase or movement happened. */
    date: timestamp("date", { withTimezone: true }).notNull(),
    /** When it was (or will be) charged to the account. */
    processedDate: timestamp("processed_date", { withTimezone: true }),
    description: text("description").notNull(),
    memo: text("memo"),
    /** Amount charged, in the account currency. Negative = money out. */
    amount: doublePrecision("amount").notNull(),
    currency: text("currency").notNull().default("ILS"),
    /** Amount in the currency of the purchase, when different. */
    originalAmount: doublePrecision("original_amount"),
    originalCurrency: text("original_currency"),
    pending: boolean("pending").notNull().default(false),
    installmentNumber: integer("installment_number"),
    installmentTotal: integer("installment_total"),
    /** Category as the provider labels it, if it does. */
    providerCategory: text("provider_category"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("finance_transactions_account_key_idx").on(t.accountId, t.externalKey),
    index("finance_transactions_user_date_idx").on(t.userId, t.date),
  ],
);

/**
 * reported - the provider gave this balance on a sync that day
 * derived  - worked back from a reported balance through the transactions; a
 *            reported balance for the same day always wins over a derived one
 */
export type BalanceSnapshotSource = "reported" | "derived";

/** One end-of-day balance per account per calendar day in Israel. Feeds the net-worth history. */
export const financeBalanceSnapshots = pgTable(
  "finance_balance_snapshots",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "2026-11-16", the day in Asia/Jerusalem. */
    day: date("day", { mode: "string" }).notNull(),
    balance: doublePrecision("balance").notNull(),
    source: text("source").$type<BalanceSnapshotSource>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.day] }), index("finance_balance_snapshots_user_day_idx").on(t.userId, t.day)],
);

/** One row per sync attempt, for troubleshooting. */
export const financeSyncRuns = pgTable(
  "finance_sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => financeConnections.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok"),
    errorType: text("error_type"),
    errorMessage: text("error_message"),
    accounts: integer("accounts"),
    newTransactions: integer("new_transactions"),
  },
  (t) => [index("finance_sync_runs_connection_idx").on(t.connectionId, t.startedAt)],
);
