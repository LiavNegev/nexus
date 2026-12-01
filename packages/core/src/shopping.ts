// Pure reminder logic for the shopping module: when is an item likely to run out?

const DAY_MS = 24 * 60 * 60 * 1000;

/** Purchases needed before a cycle is learned (three purchases give two gaps). */
export const MIN_PURCHASES_TO_LEARN = 3;
/** Only the most recent gaps count, so the estimate follows changing habits. */
const MAX_GAPS = 6;

/**
 * Learns how often an item is bought: the median number of days between recent
 * purchases. The median ignores a one-off gap (a holiday, a bulk buy).
 * Purchases on the same calendar day count once. Null until there is enough history.
 */
export function learnCycleDays(purchaseDates: readonly Date[]): number | null {
  const days = [...new Set(purchaseDates.map((date) => Math.floor(date.getTime() / DAY_MS)))].sort((a, b) => a - b);
  if (days.length < MIN_PURCHASES_TO_LEARN) return null;
  const gaps: number[] = [];
  for (let i = 1; i < days.length; i++) gaps.push(days[i]! - days[i - 1]!);
  const recent = gaps.slice(-MAX_GAPS).sort((a, b) => a - b);
  const middle = Math.floor(recent.length / 2);
  const median = recent.length % 2 ? recent[middle]! : (recent[middle - 1]! + recent[middle]!) / 2;
  return Math.max(1, Math.round(median));
}

export interface ReminderInput {
  /** Fixed cycle set by the user; wins over the learned one. */
  cycleDays: number | null;
  learnedCycleDays: number | null;
  lastPurchasedAt: Date | null;
  snoozedUntil: Date | null;
}

export interface Reminder {
  /** The cycle in use, or null when there is none yet. */
  cycleDays: number | null;
  source: "fixed" | "learned" | null;
  /** When to remind; null when there is no cycle or the item was never bought. */
  dueAt: Date | null;
}

export function computeReminder(input: ReminderInput): Reminder {
  const cycleDays = input.cycleDays ?? input.learnedCycleDays;
  const source = input.cycleDays !== null ? "fixed" : input.learnedCycleDays !== null ? "learned" : null;
  if (cycleDays === null || !input.lastPurchasedAt) return { cycleDays, source, dueAt: null };
  let dueAt = new Date(input.lastPurchasedAt.getTime() + cycleDays * DAY_MS);
  if (input.snoozedUntil && input.snoozedUntil > dueAt) dueAt = input.snoozedUntil;
  return { cycleDays, source, dueAt };
}

/** "I still have it": wait a quarter of the cycle before asking again (2 to 14 days). */
export function snoozeUntil(cycleDays: number | null, now: Date): Date {
  const days = Math.min(14, Math.max(2, Math.round((cycleDays ?? 8) / 4)));
  return new Date(now.getTime() + days * DAY_MS);
}

/** A trip left open this long is closed automatically, so checked items get recorded. */
export const AUTO_FINISH_AFTER_MS = 6 * 60 * 60 * 1000;
