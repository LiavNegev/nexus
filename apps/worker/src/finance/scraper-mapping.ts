import type { FetchedAccount, FetchedTransaction, SyncErrorType } from "@panel/core/finance";

// Turns what israeli-bank-scrapers returns into the provider-neutral shape the
// panel stores. Kept apart from the library itself so it can be unit tested
// without loading a browser.

/** The fields of the library's transaction that the panel reads. */
export interface LibraryTransaction {
  identifier?: string | number | null;
  date: string;
  processedDate?: string;
  originalAmount: number;
  originalCurrency?: string;
  chargedAmount: number;
  chargedCurrency?: string;
  description?: string;
  memo?: string;
  status?: string;
  installments?: { number: number; total: number };
  category?: string;
}

export interface LibraryAccount {
  accountNumber: string;
  balance?: number;
  txns: LibraryTransaction[];
}

const date = (value: string | undefined): Date | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** The sites report shekels as "ILS", "NIS" or the symbol, and sometimes not at all. */
export function normalizeCurrency(value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === "₪" || trimmed.toUpperCase() === "NIS") return "ILS";
  if (trimmed === "$") return "USD";
  if (trimmed === "€") return "EUR";
  return trimmed.toUpperCase();
}

export function mapTransaction(txn: LibraryTransaction): FetchedTransaction | null {
  const when = date(txn.date);
  if (!when || !Number.isFinite(txn.chargedAmount)) return null;
  // Compare normalized codes: Cal reports "₪" for the purchase and nothing at all
  // for the charge while a transaction is pending, which is not a foreign purchase.
  const currency = normalizeCurrency(txn.chargedCurrency);
  const originalCurrency = txn.originalCurrency ? normalizeCurrency(txn.originalCurrency) : null;
  const foreign = originalCurrency !== null && originalCurrency !== currency && Number.isFinite(txn.originalAmount);
  return {
    identifier: txn.identifier === undefined || txn.identifier === null ? null : String(txn.identifier),
    date: when,
    processedDate: date(txn.processedDate),
    description: (txn.description ?? "").trim() || "—",
    memo: txn.memo?.trim() || null,
    amount: txn.chargedAmount,
    currency,
    originalAmount: foreign ? txn.originalAmount : null,
    originalCurrency: foreign ? originalCurrency : null,
    pending: txn.status === "pending",
    installmentNumber: txn.installments?.number ?? null,
    installmentTotal: txn.installments?.total ?? null,
    providerCategory: txn.category?.trim() || null,
  };
}

export function mapAccount(account: LibraryAccount): FetchedAccount {
  return {
    externalId: account.accountNumber,
    currency: "ILS",
    balance: typeof account.balance === "number" && Number.isFinite(account.balance) ? account.balance : null,
    transactions: account.txns.flatMap((txn) => mapTransaction(txn) ?? []),
  };
}

const SYNC_ERROR_TYPES: readonly SyncErrorType[] = ["invalid_credentials", "change_password", "blocked", "timeout", "otp_required", "provider_error", "unknown"];

/**
 * Our own scraper code marks the errors it raises with a leading "[type]", because
 * the library turns every thrown error into a generic one and keeps only its text.
 */
export function readMarkedError(message: string): { errorType: SyncErrorType; message: string } | null {
  const match = /^\[([a-z_]+)\]\s*/.exec(message);
  const type = match?.[1] as SyncErrorType | undefined;
  if (!match || !type || !SYNC_ERROR_TYPES.includes(type)) return null;
  return { errorType: type, message: message.slice(match[0].length) };
}
