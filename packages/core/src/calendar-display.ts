// Display-only helpers for calendar events. Nothing here touches storage or the API.

const BIRTHDAY_SUFFIX = /^(.*?)\s*['’]s birthday\s*$/i;
const HEBREW = /[\u0590-\u05FF]/;
const ALREADY_BIRTHDAY = /יום\s?הולדת|יומהולדת|birthday/i;

/** Google appends "'s birthday" to the contact's name, whatever language the name is in. */
export function isBirthdayTitle(title: string): boolean {
  return BIRTHDAY_SUFFIX.test(title);
}

/**
 * How a birthday is written in the UI language: `name` is the contact's name, `hebrewName` says
 * whether it is written in Hebrew (an English line must not start with it, or bidi scrambles it).
 * The words come from the message files; see apps/web/src/lib/event-title.ts.
 */
export type BirthdayFormat = (name: string, hebrewName: boolean) => string;

/**
 * Fixes the mixed-language birthday titles Google generates ("<Hebrew name>'s birthday").
 * Titles without the suffix are returned untouched.
 */
export function displayEventTitle(title: string, birthday: BirthdayFormat): string {
  const match = BIRTHDAY_SUFFIX.exec(title);
  if (!match) return title;
  const name = match[1]!.trim();
  if (!name) return title;
  // The name already says it is a birthday (a hand-made contact name): the suffix is just noise.
  if (ALREADY_BIRTHDAY.test(name)) return name;
  return birthday(name, HEBREW.test(name));
}

export interface RoutineCandidate {
  calendarId: string;
  title: string;
  allDay: boolean;
  /** True when the event is an instance of a repeating series. */
  recurring: boolean;
  start: Date;
}

const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const seriesKey = (e: RoutineCandidate) => `${e.calendarId}\u0000${e.title.trim().toLowerCase()}`;
const DAY_MS = 86_400_000;

/**
 * Which events are daily routines (Wake up, Sleep...) that crowd out the real ones.
 *
 * The client only has the events of the loaded range, and the API does not expose the series id,
 * so a "series" is: recurring instances with the same calendar and the same title. A series is a
 * routine when either
 *   (a) it occurs on at least 5 distinct days inside some 7-day window, or
 *   (b) the range has at least 3 Sun-Thu days and the series occurs on at least 70% of them.
 * Rule (a) catches a routine in any view of a week or more; rule (b) covers a work-week routine
 * that skips the weekend. A weekly meeting (1 day per window) is never hidden. All-day events,
 * birthdays and non-repeating events never count. Returns the ids of the routine events.
 */
export function findRoutineIds(events: readonly (RoutineCandidate & { id: string })[], range: { from: Date; to: Date }): Set<string> {
  const series = new Map<string, { days: Set<number>; ids: string[] }>();
  for (const event of events) {
    if (!event.recurring || event.allDay || isBirthdayTitle(event.title)) continue;
    const key = seriesKey(event);
    const entry = series.get(key) ?? { days: new Set<number>(), ids: [] };
    entry.days.add(dayKey(event.start));
    entry.ids.push(event.id);
    series.set(key, entry);
  }

  // Sun-Thu days in the range, as the denominator of rule (b).
  let workDays = 0;
  const workSet = new Set<number>();
  for (let t = range.from.getTime(); t < range.to.getTime(); t += DAY_MS) {
    // Noon steps keep daylight-saving shifts from skipping or repeating a date.
    const d = new Date(t);
    const noon = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    if (noon.getDay() <= 4 && !workSet.has(dayKey(noon))) {
      workSet.add(dayKey(noon));
      workDays++;
    }
  }

  const routines = new Set<string>();
  for (const { days, ids } of series.values()) {
    const sorted = [...days].map(keyToDate).sort((a, b) => a.getTime() - b.getTime());
    let dense = false;
    for (let i = 0; i + 4 < sorted.length && !dense; i++) {
      // Five occurrences whose first and fifth are at most 6 days apart.
      const span = Math.round((sorted[i + 4]!.getTime() - sorted[i]!.getTime()) / DAY_MS);
      if (span <= 6) dense = true;
    }
    const workHits = sorted.filter((d) => workSet.has(dayKey(d))).length;
    const mostWorkDays = workDays >= 3 && workHits / workDays >= 0.7;
    if (dense || mostWorkDays) for (const id of ids) routines.add(id);
  }
  return routines;
}

function keyToDate(key: number): Date {
  return new Date(Math.floor(key / 10000), Math.floor((key % 10000) / 100) - 1, key % 100, 12);
}
