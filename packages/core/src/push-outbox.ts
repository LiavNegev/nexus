import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { notificationText, notificationTitle } from "./notification-text";
import { readNotificationPrefs } from "./preferences";
import { sendPush, vapidKeys, vapidSubject, type PushMessage, type SendOptions } from "./web-push";

// New rows of the notification center, pushed to the browsers of their owner. The worker calls this
// every few seconds, so it works for rows written by any process and never delays the writer.

const { notifications, session, systemState, user, userPreferences, webPushSubscriptions } = schema;

const STATE_KEY = "webPush.outbox";
/** Older rows are not pushed any more, e.g. after the worker was down for the night. They stay in the center. */
const MAX_AGE_MS = 15 * 60_000;
const MAX_BODY = 300;

interface OutboxState {
  /** When push was first switched on here: nothing older is ever sent. */
  since: string;
  /** Rows of the last MAX_AGE_MS that were taken care of. Ids and not a time: rows can become visible out of order. */
  done: string[];
}

/** Takes the rows nobody handled yet and marks them handled in one step, so a crash or a second worker cannot repeat a push. */
async function claim(db: Database) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${STATE_KEY}, 0))`);
    const { rows } = await tx.execute<{ now: string }>(sql`select (extract(epoch from now()) * 1000)::bigint::text as now`);
    const now = Number(rows[0]!.now);
    const store = (value: OutboxState) =>
      tx
        .insert(systemState)
        .values({ key: STATE_KEY, value: { ...value } })
        .onConflictDoUpdate({ target: systemState.key, set: { value: { ...value }, updatedAt: new Date() } });

    const [stored] = await tx.select({ value: systemState.value }).from(systemState).where(eq(systemState.key, STATE_KEY)).limit(1);
    const state = stored?.value as OutboxState | undefined;
    if (!state) {
      await store({ since: new Date(now).toISOString(), done: [] });
      return [];
    }
    const after = new Date(Math.max(Date.parse(state.since), now - MAX_AGE_MS));
    const recent = await tx.select().from(notifications).where(gt(notifications.createdAt, after)).orderBy(notifications.createdAt);
    const done = new Set(state.done);
    const fresh = recent.filter((row) => !done.has(row.id));
    if (fresh.length) await store({ since: state.since, done: recent.map((row) => row.id) });
    return fresh.filter((row) => row.readAt === null);
  });
}

export type OutboxOptions = Partial<Pick<SendOptions, "allowEndpoint">> & { timeZone?: string };

/** Pushes what is new. Best effort: a push service that fails is not asked again for the same row. */
export async function deliverPushes(db: Database, { allowEndpoint, timeZone = process.env.TZ || "Asia/Jerusalem" }: OutboxOptions = {}): Promise<{ sent: number; failed: number; gone: number }> {
  const result = { sent: 0, failed: 0, gone: 0 };
  const rows = await claim(db);
  if (!rows.length) return result;

  const browsers = await db
    .select({ subscription: webPushSubscriptions, locale: user.locale, timeFormat: user.timeFormat, dateFormat: user.dateFormat, prefs: userPreferences.notifications })
    .from(webPushSubscriptions)
    .innerJoin(user, eq(webPushSubscriptions.userId, user.id))
    // Signing out deletes the session, and the subscription with it; an expired session counts as signed out.
    .innerJoin(session, eq(webPushSubscriptions.sessionId, session.id))
    .leftJoin(userPreferences, eq(userPreferences.userId, user.id))
    .where(and(inArray(webPushSubscriptions.userId, [...new Set(rows.map((row) => row.userId))]), gt(session.expiresAt, sql`now()`)));
  if (!browsers.length) return result;

  const options: SendOptions = { vapid: await vapidKeys(db), subject: vapidSubject(), allowEndpoint };
  const gone = new Set<string>();
  for (const row of rows) {
    const targets = browsers.filter((b) => b.subscription.userId === row.userId && b.subscription.createdAt <= row.createdAt && !gone.has(b.subscription.id) && readNotificationPrefs(b.prefs).enabled);
    await Promise.all(
      targets.map(async ({ subscription, timeFormat, dateFormat, ...person }) => {
        const locale = person.locale === "en" ? "en" : "he";
        const text = notificationText(row, { locale, timeFormat, dateFormat, timeZone });
        const message: PushMessage = {
          title: notificationTitle(row.module, locale),
          body: [...text].slice(0, MAX_BODY).join(""),
          link: row.link ?? "/notifications",
          tag: row.dedupeKey ?? row.id,
          dir: locale === "he" ? "rtl" : "ltr",
          lang: locale,
        };
        const outcome = await sendPush({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, message, options);
        result[outcome] += 1;
        if (outcome === "gone") gone.add(subscription.id);
      }),
    );
  }
  if (gone.size) await db.delete(webPushSubscriptions).where(inArray(webPushSubscriptions.id, [...gone]));
  return result;
}
