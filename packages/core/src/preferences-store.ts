import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { NAV_ITEMS, readNavPrefs, readNotificationPrefs, type NavPrefs, type NotificationPrefs, type NotificationType } from "./preferences";
import { isPrinterConfigured } from "./printer/store";

const { calendarAccounts, userPreferences } = schema;

async function load(db: Database, userId: string) {
  const [row] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
  return row;
}

const save = (db: Database, userId: string, values: { navigation?: Record<string, unknown> | null; notifications?: Record<string, unknown> }) =>
  db
    .insert(userPreferences)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { ...values, updatedAt: new Date() } });

export const getNavPrefs = async (db: Database, userId: string): Promise<NavPrefs> => readNavPrefs((await load(db, userId))?.navigation);

/** The default bar is stored as nothing, so it follows later versions of the default. */
export async function saveNavPrefs(db: Database, userId: string, input: { order: readonly string[]; hidden: readonly string[] }): Promise<NavPrefs> {
  const prefs = readNavPrefs(input);
  const isDefault = prefs.hidden.length === 0 && prefs.order.every((item, index) => item === NAV_ITEMS[index]);
  await save(db, userId, { navigation: isDefault ? null : { ...prefs } });
  return prefs;
}

export const getNotificationPrefs = async (db: Database, userId: string): Promise<NotificationPrefs> => readNotificationPrefs((await load(db, userId))?.notifications);

export async function saveNotificationPrefs(db: Database, userId: string, prefs: NotificationPrefs): Promise<NotificationPrefs> {
  await save(db, userId, { notifications: { ...prefs } });
  return prefs;
}

export type SourceReason = "admin_only" | "google_not_connected" | "printer_not_connected";
export type NotificationSources = Record<NotificationType, { available: boolean; reason: SourceReason | null }>;

/** What each type needs before it can ever send anything, for this person. Reads our own database only. */
export async function notificationSources(db: Database, user: { id: string; isAdmin: boolean }): Promise<NotificationSources> {
  const [account] = await db.select({ status: calendarAccounts.status, token: calendarAccounts.refreshTokenEnc }).from(calendarAccounts).where(eq(calendarAccounts.userId, user.id)).limit(1);
  const source = (available: boolean, reason: SourceReason) => ({ available, reason: available ? null : reason });
  const google = source(!!account?.token && account.status !== "needs_auth", "google_not_connected");
  const server = source(user.isAdmin, "admin_only");
  const printer = source(await isPrinterConfigured(db, user.id), "printer_not_connected");
  return { meals: { available: true, reason: null }, calendar: google, tasks: google, serverContainers: server, serverDisk: server, printerFinished: printer, printerFailed: printer };
}
