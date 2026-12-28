import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { createNotification } from "./notifications";
import { readNotificationPrefs, wants, type NotificationType } from "./preferences";
import type { Problem } from "./server-metrics";

const { user, userPreferences } = schema;

export const serverAlertType = (kind: string): NotificationType => (kind.startsWith("server.disk") ? "serverDisk" : "serverContainers");

/** Tells the admins who want to know. The Server page is theirs only, so members get no alert either. */
export async function sendServerAlerts(db: Database, problems: readonly Problem[]): Promise<void> {
  if (!problems.length) return;
  const admins = await db.select({ id: user.id, stored: userPreferences.notifications }).from(user).leftJoin(userPreferences, eq(userPreferences.userId, user.id)).where(eq(user.role, "admin"));
  for (const { key, kind, severity, params, link } of problems) {
    for (const admin of admins) {
      if (!wants(readNotificationPrefs(admin.stored), serverAlertType(kind))) continue;
      await createNotification(db, { userId: admin.id, module: "server", kind, severity, params, link, dedupeKey: `server:${key}` });
    }
  }
}
