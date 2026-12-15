// Calendar date math. Everything here works in the browser's local time zone.

export const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Adds calendar days (safe across daylight-saving changes, unlike adding 24 hours). */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes());
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export type WeekStart = "sunday" | "monday";

/** The first day of the week on or before the date. Sunday by default, as in Israel; Monday is a setting. */
export function startOfWeek(date: Date, weekStart: WeekStart = "sunday"): Date {
  const offset = (date.getDay() - (weekStart === "monday" ? 1 : 0) + 7) % 7;
  return addDays(startOfDay(date), -offset);
}

/** Friday and Saturday: the Israeli weekend, tinted in the month and week grids. */
export function isWeekend(date: Date): boolean {
  return date.getDay() === 5 || date.getDay() === 6;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-11-15" for the local date. */
export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "09:30" for the local time. */
export function toTimeString(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local midnight of a "YYYY-MM-DD" string. */
export function parseDateString(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Local date and time from "YYYY-MM-DD" and "HH:MM". */
export function combine(date: string, time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const result = parseDateString(date);
  result.setHours(hours ?? 0, minutes ?? 0);
  return result;
}

/** The whole weeks a month spans (4, 5 or 6), starting on the first day of the week. */
export function monthGrid(month: Date, weekStart: WeekStart = "sunday"): Date[] {
  const firstOfMonth = new Date(month.getFullYear(), month.getMonth(), 1);
  const first = startOfWeek(firstOfMonth, weekStart);
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = Math.round((firstOfMonth.getTime() - first.getTime()) / DAY_MS);
  const weeks = Math.ceil((lead + daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => addDays(first, index));
}

export type CalendarViewMode = "month" | "week" | "day" | "agenda";

export const AGENDA_DAYS = 30;

/** The time span a view shows, as [from, to). */
export function visibleRange(view: CalendarViewMode, anchor: Date, weekStart: WeekStart = "sunday"): { from: Date; to: Date } {
  switch (view) {
    case "month": {
      const days = monthGrid(anchor, weekStart);
      return { from: days[0]!, to: addDays(days[days.length - 1]!, 1) };
    }
    case "week": {
      const from = startOfWeek(anchor, weekStart);
      return { from, to: addDays(from, 7) };
    }
    case "day":
      return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 1) };
    case "agenda":
      return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), AGENDA_DAYS) };
  }
}

/** Moves the anchor one step back or forward in the given view. */
export function shiftAnchor(view: CalendarViewMode, anchor: Date, direction: -1 | 1): Date {
  if (view === "month") return addMonths(anchor, direction);
  return addDays(anchor, direction * (view === "week" ? 7 : view === "day" ? 1 : AGENDA_DAYS));
}

export interface Span {
  start: Date;
  /** Exclusive. */
  end: Date;
}

/** Does the span touch the given local day? */
export function overlapsDay(span: Span, day: Date): boolean {
  const dayStart = startOfDay(day);
  return span.start < addDays(dayStart, 1) && span.end > dayStart;
}

export interface Placed<T> {
  item: T;
  /** Column index among overlapping events, and how many columns that group uses. */
  lane: number;
  lanes: number;
}

/**
 * Lays out overlapping timed events side by side: each event takes the first
 * free column, and events that overlap (directly or through a chain) share a width.
 */
export function placeInLanes<T extends Span>(items: T[]): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
  const placed: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = 0;

  const closeCluster = () => {
    for (const entry of cluster) entry.lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    if (cluster.length && item.start.getTime() >= clusterEnd) closeCluster();
    let lane = laneEnds.findIndex((end) => end <= item.start.getTime());
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.end.getTime();
    clusterEnd = Math.max(clusterEnd, item.end.getTime());
    const entry = { item, lane, lanes: 1 };
    cluster.push(entry);
    placed.push(entry);
  }
  closeCluster();
  return placed;
}
