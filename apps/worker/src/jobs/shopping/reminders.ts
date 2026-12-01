import { createNotification } from "@panel/core/notifications";
import { dueItemNames, finishAbandonedTrips } from "@panel/core/shopping-store";
import { schema } from "@panel/db";
import type { JobContext } from "../../jobs";

const MAX_NAMES = 5;

/** Morning reminder: one notification per user listing the items that are probably running out. */
export async function shoppingReminders({ db }: JobContext): Promise<void> {
  const users = await db.select({ id: schema.user.id }).from(schema.user);
  const today = new Date().toISOString().slice(0, 10);
  for (const user of users) {
    const names = await dueItemNames(db, user.id);
    if (names.length === 0) continue;
    const shown = names.slice(0, MAX_NAMES).join(", ") + (names.length > MAX_NAMES ? "…" : "");
    await createNotification(db, {
      userId: user.id,
      module: "shopping",
      kind: "shopping.itemsDue",
      params: { count: names.length, names: shown },
      link: "/shopping",
      // At most one reminder a day, and none while yesterday's is still unread.
      dedupeKey: `shopping:due`,
    });
    console.log(`[shopping.reminders] ${names.length} item(s) due for one user on ${today}`);
  }
}

/** Records the purchases of a shopping trip that was never closed by hand. */
export async function closeAbandonedTrips({ db }: JobContext): Promise<void> {
  const closed = await finishAbandonedTrips(db);
  if (closed.length) console.log(`[shopping.close-trips] closed ${closed.length} open trip(s)`);
}
