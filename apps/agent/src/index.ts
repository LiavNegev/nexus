import { claimNextJob, failInterruptedJobs } from "@panel/core/apps/store";
import { createDatabase } from "@panel/db";
import { config } from "./config";
import { dockerOk } from "./docker";
import { checkRoot } from "./files";
import { runJob } from "./jobs";

/**
 * The app store's agent. It holds the Docker socket and has no listening port:
 * it only polls the database for jobs (one at a time) and carries them out with
 * Compose files it renders itself from the catalog built into this image.
 */

const POLL_MS = 3000;
const { db, pool } = createDatabase();
let stopped = false;
let busy = false;

async function tick(): Promise<void> {
  if (busy || stopped) return;
  busy = true;
  try {
    for (;;) {
      const job = await claimNextJob(db);
      if (!job || stopped) break;
      await runJob(db, job);
    }
  } catch (error) {
    console.error("[agent] loop error:", error);
  } finally {
    busy = false;
  }
}

async function main(): Promise<void> {
  await checkRoot();
  const version = await dockerOk(["compose", "version", "--short"]);
  console.log(`[agent] apps in ${config.appsRoot}, projects ${config.projectPrefix}*, compose ${version.stdout.trim()}`);
  await failInterruptedJobs(db);
  void tick();
  const timer = setInterval(() => void tick(), POLL_MS);
  const stop = () => {
    stopped = true;
    clearInterval(timer);
    void pool.end().finally(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((error: unknown) => {
  console.error("[agent] cannot start:", error);
  process.exit(1);
});
