import { checkImageUpdates } from "@panel/core/image-updates-store";
import { createNotification } from "@panel/core/notifications";
import { schema } from "@panel/db";
import type { JobContext } from "../../jobs";

const MAX_NAMES = 5;

/**
 * Asks each image's registry whether its tag moved, and tells the users about updates
 * not announced before (no dedupe key: an unread older notice must not swallow new ones).
 */
export async function checkImageUpdatesJob({ db }: JobContext): Promise<void> {
  const summary = await checkImageUpdates(db);
  console.log(
    `[server.check-image-updates] ${summary.checked} container(s), ${summary.available.length} with updates, ${summary.errors} error(s)`,
  );
  if (summary.newlyAvailable.length === 0) return;
  const names = summary.newlyAvailable.slice(0, MAX_NAMES).join(", ") + (summary.newlyAvailable.length > MAX_NAMES ? "…" : "");
  const users = await db.select({ id: schema.user.id }).from(schema.user);
  for (const user of users) {
    await createNotification(db, {
      userId: user.id,
      module: "server",
      kind: "server.imageUpdates",
      params: { count: summary.newlyAvailable.length, names },
      link: "/server",
    });
  }
}
