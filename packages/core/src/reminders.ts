import type { MealSlot } from "@panel/db/schema";
import { addDays, MEALS, todayIn } from "./nutrition";
import { wants, type NotificationPrefs } from "./preferences";

// "What is due when", pure. The worker (which sends) and GET /notifications/upcoming (from which the
// phone sets its alarms) both use dueReminders, so their keys and times are always the same.

/** A reminder that was missed (worker restarting, a skipped minute) is still sent this long after its time. */
export const CATCH_UP_MS = 10 * 60_000;

export interface ReminderEvent {
  /** Google's id: the local row gets a new id on every full sync. */
  googleId: string;
  title: string;
  allDay: boolean;
  startAt: Date;
}
export interface ReminderTask {
  listId: string;
  id: string;
  title: string;
  /** YYYY-MM-DD */
  due: string;
}

export interface Reminder {
  /** Names the thing it is about; sent once per key, ever. */
  key: string;
  at: Date;
  module: "nutrition" | "calendar" | "tasks";
  kind: "nutrition.mealReminder" | "calendar.eventSoon" | "tasks.due";
  params: Record<string, string | number>;
  link: string;
  meal?: MealSlot;
  day?: string;
}

/** Reminders with `from < at <= to`. */
export interface Period {
  from: Date;
  to: Date;
  timeZone: string;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** How far the zone's clock is ahead of UTC at this moment, in ms. */
function offsetAt(timeZone: string, ms: number): number {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    clocks.set(timeZone, clock);
  }
  const part = Object.fromEntries(clock.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!) - Math.floor(ms / 1000) * 1000;
}

/**
 * The moment a clock on the wall shows `time` on `day`. When clocks go back and the time comes
 * twice, the first; when they go forward and it is skipped, the same distance after the jump
 * (02:30 becomes 03:30). So every day has exactly one.
 */
export function wallTime(day: string, time: string, timeZone: string): Date {
  const wall = Date.parse(`${day}T${time}:00Z`);
  const candidates = [-1, 1].map((side) => wall - offsetAt(timeZone, wall + side * 86_400_000));
  return new Date(candidates.find((ms) => ms + offsetAt(timeZone, ms) === wall) ?? candidates[0]!);
}

const within = (at: Date, { from, to }: Period) => at > from && at <= to;

/** Each day's moment for a time of day, inside the period. */
function moments(time: string, period: Period): { day: string; at: Date }[] {
  const found: { day: string; at: Date }[] = [];
  const last = todayIn(period.timeZone, period.to);
  for (let day = todayIn(period.timeZone, period.from); day <= last; day = addDays(day, 1)) {
    const at = wallTime(day, time, period.timeZone);
    if (within(at, period)) found.push({ day, at });
  }
  return found;
}

/** When task reminders go out in this period; empty = no need to ask Google for the tasks. */
export const taskMoments = (prefs: NotificationPrefs, period: Period) => (wants(prefs, "tasks") ? moments(prefs.tasks.time, period) : []);

export const loggedKey = (day: string, meal: MealSlot) => `${day}:${meal}`;

export interface ReminderSources {
  /** loggedKey of every meal that already has something logged. */
  logged: ReadonlySet<string>;
  /** Timed and all-day events; all-day ones have no moment to be "soon" before, so they get no reminder. */
  events: readonly ReminderEvent[];
  /** Open tasks with a due date. */
  tasks: readonly ReminderTask[];
}

export function dueReminders(prefs: NotificationPrefs, sources: ReminderSources, period: Period): Reminder[] {
  const found = new Map<string, Reminder>();
  const add = (reminder: Reminder) => {
    // The same event can sit in two of the person's calendars.
    if (!found.has(reminder.key)) found.set(reminder.key, reminder);
  };

  if (wants(prefs, "meals")) {
    for (const meal of MEALS) {
      const time = prefs.meals.times[meal];
      if (time === null) continue;
      for (const { day, at } of moments(time, period)) {
        if (sources.logged.has(loggedKey(day, meal))) continue;
        add({ key: `nutrition:meal:${day}:${meal}`, at, module: "nutrition", kind: "nutrition.mealReminder", params: { meal }, link: "/nutrition", meal, day });
      }
    }
  }

  if (wants(prefs, "calendar")) {
    const minutes = prefs.calendar.leadMinutes;
    for (const event of sources.events) {
      const at = new Date(event.startAt.getTime() - minutes * 60_000);
      if (event.allDay || !within(at, period)) continue;
      const start = event.startAt.toISOString();
      add({ key: `calendar:${event.googleId}:${start}`, at, module: "calendar", kind: "calendar.eventSoon", params: { title: event.title, at: start, minutes }, link: "/calendar" });
    }
  }

  const { daysBefore } = prefs.tasks;
  for (const { day, at } of taskMoments(prefs, period)) {
    const due = addDays(day, daysBefore);
    for (const task of sources.tasks) {
      if (task.due !== due) continue;
      add({ key: `tasks:${task.listId}:${task.id}:${due}`, at, module: "tasks", kind: "tasks.due", params: { title: task.title, daysBefore }, link: "/tasks" });
    }
  }

  return [...found.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
}
