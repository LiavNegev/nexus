import { syncAllAccounts } from "@panel/core/calendar-store";
import type { JobContext } from "../../jobs";

/** Pulls changes from Google for every connected account. */
export async function calendarSync({ db }: JobContext): Promise<void> {
  const { synced, failed } = await syncAllAccounts(db);
  // A failure is logged once, when the account first fails (calendar-store); not every run.
  if (synced) console.log(`[calendar.sync] synced ${synced} account(s), ${failed} failed`);
}
