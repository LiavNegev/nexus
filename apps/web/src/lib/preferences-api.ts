import "server-only";
import { availableNav } from "@panel/core/nav";
import { CALENDAR_LEADS, isTimeOfDay, NAV_ITEMS, TASK_LEADS, type NavPrefs, type NotificationPrefs } from "@panel/core/preferences";
import { notificationSources } from "@panel/core/preferences-store";
import { hasSubscription, isPushEndpoint, validPushKeys, vapidKeys } from "@panel/core/web-push";
import { getDb } from "@panel/db";
import { z } from "zod";
import { getSessionId, type SessionUser } from "./session";

const navItems = z.array(z.enum(NAV_ITEMS)).max(NAV_ITEMS.length);
export const navigationSchema = z.object({ order: navItems, hidden: navItems }).strict();

const toggle = z.object({ enabled: z.boolean() }).strict();
const time = z.string().refine(isTimeOfDay);
const offered = (values: readonly number[]) => z.number().refine((value) => values.includes(value));
export const notificationPrefsSchema: z.ZodType<NotificationPrefs> = z
  .object({
    enabled: z.boolean(),
    meals: z.object({ enabled: z.boolean(), times: z.object({ breakfast: time.nullable(), lunch: time.nullable(), dinner: time.nullable(), snack: time.nullable() }).strict() }).strict(),
    calendar: z.object({ enabled: z.boolean(), leadMinutes: offered(CALENDAR_LEADS) }).strict(),
    tasks: z.object({ enabled: z.boolean(), daysBefore: offered(TASK_LEADS), time }).strict(),
    serverContainers: toggle,
    serverDisk: toggle,
    printerFinished: toggle,
    printerFailed: toggle,
  })
  .strict();

// Not strict: PushSubscription.toJSON() also carries expirationTime.
export const subscriptionSchema = z.object({
  endpoint: z.string().refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }).refine(validPushKeys),
});

export const navigationView = (user: SessionUser, prefs: NavPrefs) => ({ ...prefs, available: availableNav(user.role === "admin") });

/** The settings with what they depend on, for the API and the settings page. */
export async function notificationSettingsView(user: SessionUser, prefs: NotificationPrefs) {
  const db = getDb();
  const sessionId = await getSessionId();
  const [sources, webPushKey, webPushActive] = await Promise.all([
    notificationSources(db, { id: user.id, isAdmin: user.role === "admin" }),
    // Without the encryption key there is no push; the settings still work.
    vapidKeys(db).then(
      (keys) => keys.publicKey,
      (error: unknown) => {
        console.error("[web-push] no key pair:", error instanceof Error ? error.message : error);
        return null;
      },
    ),
    sessionId ? hasSubscription(db, sessionId) : false,
  ]);
  return { prefs, sources, webPushKey, webPushActive };
}
export type NotificationSettingsView = Awaited<ReturnType<typeof notificationSettingsView>>;
