import { requestScheduledSyncs } from "@panel/core/finance-store";
import type { JobContext } from "../../jobs";

/** Twice a day: queue every connection that has automatic sync on. */
export async function financeScheduledSync({ db }: JobContext): Promise<void> {
  const queued = await requestScheduledSyncs(db);
  console.log(`[finance.scheduled-sync] queued ${queued} connection(s)`);
}
