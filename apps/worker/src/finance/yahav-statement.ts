// Bank Yahav's statement shows a running balance ("יתרה משוערכת") on every row,
// which israeli-bank-scrapers ignores. The newest row's balance is the account's
// current balance. Each row arrives as the text of all its <div> descendants, as
// the library reads them: [1] date, [4] debit, [5] credit, [6] balance.
// The balance cell is trusted only after checking it against the amounts: each
// row's balance must equal the older row's balance plus that row's amount.

const DATE_CELL = 1;
const DEBIT_CELL = 4;
const CREDIT_CELL = 5;
const BALANCE_CELL = 6;
/** Share of neighbouring rows that must agree before the column is trusted. */
const MIN_AGREEMENT = 0.8;

/** "1,234.56", "-1,234.56", "1,234.56-" or "₪ 1,234.56" to a number. Anything else is null, never 0. */
export function parseAmount(text: string | undefined): number | null {
  const match = /^\s*(-?)\s*₪?\s*(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?\s*(-?)\s*₪?\s*$/.exec(text ?? "");
  if (!match) return null;
  const [, leadingMinus, whole, fraction = "", trailingMinus] = match;
  const value = Number.parseFloat(`${whole!.replace(/,/g, "")}${fraction}`);
  return leadingMinus || trailingMinus ? -value : value;
}

/** "12/11/2026" to "2026-11-12"; null when it is not a date. */
export function parseDay(text: string | undefined): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text?.trim() ?? "");
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

export type StatementBalance =
  | { ok: true; balance: number; checkedPairs: number }
  | { ok: false; reason: "no_rows" | "no_balance" | "unverified" | "inconsistent"; checkedPairs: number; agreeing: number };

export function readCurrentBalance(rawRows: string[][]): StatementBalance {
  const rows = rawRows.flatMap((cells) => {
    const day = parseDay(cells[DATE_CELL]);
    if (!day) return [];
    const debit = parseAmount(cells[DEBIT_CELL]) ?? 0;
    const credit = parseAmount(cells[CREDIT_CELL]) ?? 0;
    return [{ day, amount: credit - debit, balance: parseAmount(cells[BALANCE_CELL]) }];
  });
  if (rows.length === 0) return { ok: false, reason: "no_rows", checkedPairs: 0, agreeing: 0 };
  // The site lists the newest first; turn it around if that ever changes.
  const newestFirst = rows[0]!.day >= rows[rows.length - 1]!.day ? rows : [...rows].reverse();

  let pairs = 0;
  let agreeing = 0;
  for (let i = 0; i + 1 < newestFirst.length; i++) {
    const newer = newestFirst[i]!;
    const older = newestFirst[i + 1]!;
    if (newer.balance === null || older.balance === null) continue;
    pairs++;
    if (Math.abs(older.balance + newer.amount - newer.balance) < 0.015) agreeing++;
  }

  const balance = newestFirst[0]!.balance;
  if (balance === null) return { ok: false, reason: "no_balance", checkedPairs: pairs, agreeing };
  // Another cell also holds a number, so an unchecked column is not trusted: a
  // single row leaves the balance unknown until a statement with more rows.
  if (pairs === 0) return { ok: false, reason: "unverified", checkedPairs: 0, agreeing: 0 };
  if (agreeing / pairs < MIN_AGREEMENT) return { ok: false, reason: "inconsistent", checkedPairs: pairs, agreeing };
  return { ok: true, balance, checkedPairs: pairs };
}
