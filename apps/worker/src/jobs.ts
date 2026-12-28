import type { Database } from "@panel/db";
import { calendarSync } from "./jobs/calendar/sync";
import { financeScheduledSync } from "./jobs/finance/scheduled-sync";
import { pushAppUpdate } from "./jobs/mobile/push-app-update";
import { printerAlerts, sendReminders } from "./jobs/notifications/every-minute";
import { checkImageUpdatesJob } from "./jobs/server/check-image-updates";
import { rollupSamples } from "./jobs/server/rollup-samples";
import { closeAbandonedTrips, shoppingReminders } from "./jobs/shopping/reminders";
import { cleanupNotifications } from "./jobs/system/cleanup-notifications";

export interface JobContext {
  db: Database;
}

export interface ScheduledJob {
  /** Queue name, "<module>.<job>". */
  name: string;
  /** Cron expression, evaluated in Asia/Jerusalem. */
  cron: string;
  run(ctx: JobContext): Promise<void>;
  /** Runs too often to log every time; it logs by itself when it did something. */
  quiet?: boolean;
}

/** Every recurring background job. Each module adds its jobs here. */
export const scheduledJobs: ScheduledJob[] = [
  { name: "system.cleanup-notifications", cron: "0 3 * * *", run: cleanupNotifications },
  { name: "server.rollup-samples", cron: "7 * * * *", run: rollupSamples },
  { name: "server.check-image-updates", cron: "20 */3 * * *", run: checkImageUpdatesJob },
  { name: "calendar.sync", cron: "*/5 * * * *", run: calendarSync },
  { name: "finance.scheduled-sync", cron: "30 7,19 * * *", run: financeScheduledSync },
  { name: "shopping.reminders", cron: "0 8 * * *", run: shoppingReminders },
  { name: "mobile.push-app-update", cron: "*/5 * * * *", run: pushAppUpdate },
  { name: "notifications.reminders", cron: "* * * * *", run: sendReminders, quiet: true },
  { name: "notifications.printers", cron: "* * * * *", run: printerAlerts, quiet: true },
  { name: "shopping.close-trips", cron: "*/30 * * * *", run: closeAbandonedTrips },
];
