import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, eq, gt, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { GoogleError } from "./google-calendar";
import { todayIn } from "./nutrition";
import { createNotification } from "./notifications";
import { readNotificationPrefs, wants, type NotificationPrefs } from "./preferences";
import { getNotificationPrefs } from "./preferences-store";
import { CATCH_UP_MS, dueReminders, loggedKey, taskMoments, type Period, type Reminder, type ReminderEvent, type ReminderTask } from "./reminders";
import { getTaskLists, listTasks } from "./tasks-store";

const { calendarEvents, calendars, notifications, nutritionEntries, userPreferences } = schema;

export const UPCOMING_MS = 36 * 60 * 60_000;
const defaultZone = () => process.env.TZ || "Asia/Jerusalem";

async function loggedMeals(db: Database, userId: string, prefs: NotificationPrefs, period: Period): Promise<Set<string>> {
  if (!wants(prefs, "meals")) return new Set();
  const rows = await db
    .selectDistinct({ day: nutritionEntries.day, meal: nutritionEntries.meal })
    .from(nutritionEntries)
    .where(and(eq(nutritionEntries.userId, userId), gte(nutritionEntries.day, todayIn(period.timeZone, period.from)), lte(nutritionEntries.day, todayIn(period.timeZone, period.to))));
  return new Set(rows.map((row) => loggedKey(row.day, row.meal)));
}

/** From the local copy, only the person's own calendars that are shown in the panel. */
async function events(db: Database, userId: string, prefs: NotificationPrefs, period: Period): Promise<ReminderEvent[]> {
  if (!wants(prefs, "calendar")) return [];
  const lead = prefs.calendar.leadMinutes * 60_000;
  return db
    .select({ googleId: calendarEvents.googleId, title: calendarEvents.title, allDay: calendarEvents.allDay, startAt: calendarEvents.startAt })
    .from(calendarEvents)
    .innerJoin(calendars, eq(calendarEvents.calendarId, calendars.id))
    .where(
      and(
        eq(calendars.userId, userId),
        eq(calendars.selected, true),
        eq(calendarEvents.allDay, false),
        gt(calendarEvents.startAt, new Date(period.from.getTime() + lead)),
        lte(calendarEvents.startAt, new Date(period.to.getTime() + lead)),
      ),
    );
}

interface TasksRead {
  tasks: ReminderTask[];
  /** False when a list could not be read: worth asking again. */
  complete: boolean;
}

/** The person's open tasks with a due date, from Google. A list that fails does not hide the others. */
export async function openTasks(db: Database, userId: string): Promise<TasksRead> {
  try {
    const { lists } = await getTaskLists(db, userId);
    const results = await Promise.allSettled(lists.map((list) => listTasks(db, userId, list.id)));
    const tasks = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
    return {
      tasks: tasks.flatMap(({ listId, id, title, due }) => (due ? [{ listId, id, title, due }] : [])),
      complete: results.every((result) => result.status === "fulfilled"),
    };
  } catch (error) {
    // Not the message: Google's may quote the person's data.
    console.error("[reminders] Google Tasks could not be read:", error instanceof GoogleError ? error.status : error instanceof Error ? error.name : "failed");
    return { tasks: [], complete: false };
  }
}

export interface ReminderOptions {
  now?: Date;
  timeZone?: string;
}

// Which task reminder time was already handled per person. Tasks have one reminder time a day, so
// Google is asked once, at that time, and not on every minute of the catch-up window.
const tasksDone = new Map<string, string>();

/** Sends every reminder that is due now and was not sent yet. Safe to run at any pace, and twice at once. */
export async function sendDueReminders(db: Database, { now = new Date(), timeZone = defaultZone() }: ReminderOptions = {}): Promise<number> {
  const period: Period = { from: new Date(now.getTime() - CATCH_UP_MS), to: now, timeZone };
  // Reminders start switched off, so whoever never saved the settings has none.
  const rows = await db.select({ userId: userPreferences.userId, stored: userPreferences.notifications }).from(userPreferences).where(isNotNull(userPreferences.notifications));
  let sent = 0;
  for (const { userId, stored } of rows) {
    try {
      const prefs = readNotificationPrefs(stored);
      const moment = taskMoments(prefs, period).at(-1);
      const taskRun = moment ? `${moment.at.toISOString()}:${prefs.tasks.daysBefore}` : null;
      const askGoogle = taskRun !== null && tasksDone.get(userId) !== taskRun;
      const [logged, soon, read] = await Promise.all([
        loggedMeals(db, userId, prefs, period),
        events(db, userId, prefs, period),
        askGoogle ? openTasks(db, userId) : { tasks: [], complete: false },
      ]);
      for (const reminder of dueReminders(prefs, { logged, events: soon, tasks: read.tasks }, period)) {
        const { module, kind, params, link, key } = reminder;
        if (await createNotification(db, { userId, module, kind, params, link, dedupeKey: key, once: true })) sent += 1;
      }
      if (askGoogle && read.complete) tasksDone.set(userId, taskRun);
    } catch (error) {
      console.error("[reminders] failed for one user:", error instanceof Error ? error.message : error);
    }
  }
  return sent;
}

// The last complete answer per person: a Google hiccup must not make the phone cancel its alarms.
const lastTasks = new Map<string, ReminderTask[]>();

/**
 * The reminders of the next 36 hours. Those of the catch-up window that just passed are included:
 * the phone asks again when an alarm rings, a moment after the reminder's own time.
 */
export async function upcomingReminders(db: Database, userId: string, { now = new Date(), timeZone = defaultZone() }: ReminderOptions = {}): Promise<{ enabled: boolean; items: Reminder[] }> {
  const prefs = await getNotificationPrefs(db, userId);
  const period: Period = { from: new Date(now.getTime() - CATCH_UP_MS), to: new Date(now.getTime() + UPCOMING_MS), timeZone };
  const [logged, soon, read] = await Promise.all([
    loggedMeals(db, userId, prefs, period),
    events(db, userId, prefs, period),
    taskMoments(prefs, period).length ? openTasks(db, userId) : { tasks: [], complete: false },
  ]);
  if (read.complete) lastTasks.set(userId, read.tasks);
  const tasks = read.complete ? read.tasks : (lastTasks.get(userId) ?? read.tasks);
  const items = dueReminders(prefs, { logged, events: soon, tasks }, period);
  if (!items.length) return { enabled: prefs.enabled, items };

  // Sent before its time = the lead time was changed after it went out. It will not be sent again.
  const sent = await db
    .select({ key: notifications.dedupeKey, createdAt: notifications.createdAt })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), inArray(notifications.dedupeKey, items.map((item) => item.key))));
  return { enabled: prefs.enabled, items: items.filter((item) => !sent.some((row) => row.key === item.key && row.createdAt < item.at)) };
}
