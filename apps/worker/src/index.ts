import { createDatabase, requireDatabaseUrl } from "@panel/db";
import { PgBoss } from "pg-boss";
import { startFinanceRunner } from "./finance/runner";
import { startHeartbeat } from "./heartbeat";
import { scheduledJobs } from "./jobs";
import { startPushSender } from "./push-sender";
import { startServerMonitor } from "./server/monitor";

async function main() {
  const { db, pool } = createDatabase();
  // pg-boss keeps its own tables in a separate "pgboss" schema of the same database.
  const boss = new PgBoss({
    connectionString: requireDatabaseUrl(),
    // Looks for due jobs every 10 s instead of 30: a reminder should come at its time, not half a minute later.
    cronMonitorIntervalSeconds: 10,
    cronWorkerIntervalSeconds: 2,
  });
  boss.on("error", (error) => console.error("[pg-boss]", error));
  await boss.start();

  for (const job of scheduledJobs) {
    await boss.createQueue(job.name);
    await boss.schedule(job.name, job.cron, undefined, { tz: "Asia/Jerusalem" });
    await boss.work(job.name, async () => {
      const started = Date.now();
      await job.run({ db });
      if (!job.quiet) console.log(`[${job.name}] done in ${Date.now() - started}ms`);
    });
  }

  // A fresh update check a minute after each start, so new containers do not wait three hours.
  // One at a time: a worker restarting in a loop must not pile them up.
  await boss.send("server.check-image-updates", {}, { startAfter: 60, singletonKey: "startup-check", singletonSeconds: 300 });

  const stopHeartbeat = startHeartbeat(db);
  const stopMonitor = startServerMonitor(db);
  const stopPush = startPushSender(db);
  const stopFinance = startFinanceRunner(db);
  console.log(`Worker started with ${scheduledJobs.length} scheduled job(s)`);

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down`);
    stopHeartbeat();
    stopMonitor();
    stopPush();
    stopFinance();
    await boss.stop();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  console.error("Worker failed to start:", error);
  process.exit(1);
});
