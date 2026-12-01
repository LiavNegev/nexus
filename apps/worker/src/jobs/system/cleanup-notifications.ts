import { schema } from "@panel/db";
import { and, isNotNull, lt } from "drizzle-orm";
import type { JobContext } from "../../jobs";

const RETENTION_DAYS = 90;

/** Deletes notifications that were read more than 90 days ago. */
export async function cleanupNotifications({ db }: JobContext): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(schema.notifications)
    .where(and(isNotNull(schema.notifications.readAt), lt(schema.notifications.readAt, cutoff)))
    .returning({ id: schema.notifications.id });
  console.log(`[system.cleanup-notifications] removed ${deleted.length} old notifications`);
}
