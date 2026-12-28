import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { NotificationSeverity } from "@panel/db/schema";

const { notifications } = schema;

export interface NewNotification {
  userId: string;
  module: string;
  kind: string;
  severity?: NotificationSeverity;
  params?: Record<string, string | number>;
  link?: string;
  /** If set, skipped while an unread notification with the same key exists. */
  dedupeKey?: string;
  /** With `dedupeKey`: skipped when the key was ever used, read or not (reminders). */
  once?: boolean;
}

/** Returns the new notification id, or null when deduplicated. */
export async function createNotification(db: Database, input: NewNotification): Promise<string | null> {
  if (!input.once || !input.dedupeKey) return insertNotification(db, input);
  return db.transaction(async (tx) => {
    // Held until commit: two runs at the same moment cannot both find the key unused.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`notification:${input.userId}:${input.dedupeKey}`}, 0))`);
    return insertNotification(tx as unknown as Database, input);
  });
}

async function insertNotification(db: Database, input: NewNotification): Promise<string | null> {
  if (input.dedupeKey) {
    const [existing] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, input.userId),
          eq(notifications.dedupeKey, input.dedupeKey),
          input.once ? undefined : isNull(notifications.readAt),
        ),
      )
      .limit(1);
    if (existing) return null;
  }
  const [row] = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      module: input.module,
      kind: input.kind,
      severity: input.severity ?? "info",
      params: input.params ?? {},
      link: input.link,
      dedupeKey: input.dedupeKey,
    })
    .returning({ id: notifications.id });
  return row?.id ?? null;
}

export async function listNotifications(db: Database, userId: string, limit = 50) {
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

export async function countUnread(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.value ?? 0;
}

export async function markRead(db: Database, userId: string, id: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), eq(notifications.id, id), isNull(notifications.readAt)));
}

export async function markAllRead(db: Database, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
