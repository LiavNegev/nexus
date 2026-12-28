import type { MealSlot } from "@panel/db/schema";

// What a user arranges in Settings: the phone's bottom bar and the notifications. Pure: shapes,
// defaults and reading of stored values, shared by the API, the screens and the worker. Anything
// stored that is missing or unknown falls back to its default, so old rows never break a screen.

// --- Bottom bar -----------------------------------------------------------------

/** Every item the bar can hold, in its default order. Which ones a user has depends on their modules and role. */
export const NAV_ITEMS = ["home", "calendar", "tasks", "finance", "nutrition", "shopping", "server", "apps", "smartHome", "printer", "shared", "admin", "settings"] as const;
export type NavItem = (typeof NAV_ITEMS)[number];

/** Never hidden: from here everything hidden can be brought back. */
export const LOCKED_NAV_ITEMS: readonly NavItem[] = ["settings"];

export interface NavPrefs {
  /** All items, in the user's order (hidden ones keep their place). */
  order: NavItem[];
  hidden: NavItem[];
}

const isNavItem = (value: unknown): value is NavItem => (NAV_ITEMS as readonly unknown[]).includes(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** An item added in a later version lands after the item it follows by default. */
export function readNavPrefs(stored: unknown): NavPrefs {
  const value = (stored ?? {}) as { order?: unknown; hidden?: unknown };
  const order = [...new Set(list(value.order).filter(isNavItem))];
  for (const [index, item] of NAV_ITEMS.entries()) {
    if (order.includes(item)) continue;
    const before = NAV_ITEMS.slice(0, index).findLast((candidate) => order.includes(candidate));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, item);
  }
  const hidden = [...new Set(list(value.hidden).filter(isNavItem))].filter((item) => !LOCKED_NAV_ITEMS.includes(item));
  return { order, hidden };
}

/** The bar for a user who has `available`. */
export const visibleNav = (prefs: NavPrefs, available: readonly NavItem[]): NavItem[] => prefs.order.filter((item) => available.includes(item) && !prefs.hidden.includes(item));

// --- Notifications ----------------------------------------------------------------

/** Minutes before an event. */
export const CALENDAR_LEADS = [0, 5, 10, 15, 30, 60, 120, 1440] as const;
/** Google Tasks have a due date but no time: days before it, at `time`. */
export const TASK_LEADS = [0, 1, 2, 7] as const;

export type NotificationType = "meals" | "calendar" | "tasks" | "serverContainers" | "serverDisk" | "printerFinished" | "printerFailed";
export const NOTIFICATION_TYPES: readonly NotificationType[] = ["meals", "calendar", "tasks", "serverContainers", "serverDisk", "printerFinished", "printerFailed"];

export interface NotificationPrefs {
  /** Master switch: off = none of the types below, and nothing is pushed to any device. */
  enabled: boolean;
  /** HH:MM in the server's time zone; null = no reminder for that meal. */
  meals: { enabled: boolean; times: Record<MealSlot, string | null> };
  calendar: { enabled: boolean; leadMinutes: number };
  tasks: { enabled: boolean; daysBefore: number; time: string };
  serverContainers: { enabled: boolean };
  serverDisk: { enabled: boolean };
  printerFinished: { enabled: boolean };
  printerFailed: { enabled: boolean };
}

/** Server alerts were always sent, so they stay on; reminders wait until someone asks for them. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  enabled: true,
  meals: { enabled: false, times: { breakfast: "09:00", lunch: "14:00", dinner: "20:30", snack: null } },
  calendar: { enabled: false, leadMinutes: 15 },
  tasks: { enabled: false, daysBefore: 0, time: "09:00" },
  serverContainers: { enabled: true },
  serverDisk: { enabled: true },
  printerFinished: { enabled: true },
  printerFailed: { enabled: true },
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTimeOfDay = (value: unknown): value is string => typeof value === "string" && TIME.test(value);

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : {});
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const oneOf = (value: unknown, options: readonly number[], fallback: number) => (options.includes(value as number) ? (value as number) : fallback);

export function readNotificationPrefs(stored: unknown): NotificationPrefs {
  const value = object(stored);
  const base = DEFAULT_NOTIFICATION_PREFS;
  const toggle = (key: "serverContainers" | "serverDisk" | "printerFinished" | "printerFailed") => ({ enabled: bool(object(value[key]).enabled, base[key].enabled) });
  const meals = object(value.meals);
  const times = object(meals.times);
  const time = (slot: MealSlot) => (times[slot] === null || isTimeOfDay(times[slot]) ? (times[slot] as string | null) : base.meals.times[slot]);
  const calendar = object(value.calendar);
  const tasks = object(value.tasks);
  return {
    enabled: bool(value.enabled, base.enabled),
    meals: { enabled: bool(meals.enabled, base.meals.enabled), times: { breakfast: time("breakfast"), lunch: time("lunch"), dinner: time("dinner"), snack: time("snack") } },
    calendar: { enabled: bool(calendar.enabled, base.calendar.enabled), leadMinutes: oneOf(calendar.leadMinutes, CALENDAR_LEADS, base.calendar.leadMinutes) },
    tasks: { enabled: bool(tasks.enabled, base.tasks.enabled), daysBefore: oneOf(tasks.daysBefore, TASK_LEADS, base.tasks.daysBefore), time: isTimeOfDay(tasks.time) ? tasks.time : base.tasks.time },
    serverContainers: toggle("serverContainers"),
    serverDisk: toggle("serverDisk"),
    printerFinished: toggle("printerFinished"),
    printerFailed: toggle("printerFailed"),
  };
}

/** Whether a type should be sent at all: its own switch and the master one. */
export const wants = (prefs: NotificationPrefs, type: NotificationType) => prefs.enabled && prefs[type].enabled;
