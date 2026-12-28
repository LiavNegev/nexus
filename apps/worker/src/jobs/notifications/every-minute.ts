import { checkPrinters } from "@panel/core/printer/alerts";
import { sendDueReminders } from "@panel/core/reminders-store";
import type { JobContext } from "../../jobs";

/** Meal, calendar and task reminders. */
export async function sendReminders({ db }: JobContext): Promise<void> {
  const sent = await sendDueReminders(db);
  if (sent) console.log(`[notifications.reminders] sent ${sent}`);
}

/** Its own job, so a Home Assistant that is slow to answer never delays a reminder. */
export async function printerAlerts({ db }: JobContext): Promise<void> {
  await checkPrinters(db);
}
