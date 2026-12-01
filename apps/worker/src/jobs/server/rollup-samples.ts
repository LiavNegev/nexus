import { sql } from "drizzle-orm";
import type { JobContext } from "../../jobs";

const RAW_KEEP = "24 hours";
const ROLLUP_KEEP = "30 days";

/**
 * Keeps the metric tables small: 30-second samples older than a day are
 * replaced by 5-minute averages, and everything older than 30 days is deleted.
 */
export async function rollupSamples({ db }: JobContext): Promise<void> {
  await db.transaction(async (tx) => {
    // Cut on a 5-minute boundary so no bucket is split between two runs.
    const cutoff = sql`date_bin('5 minutes', now() - interval '${sql.raw(RAW_KEEP)}', timestamptz '2000-01-01')`;
    const bucket = sql`date_bin('5 minutes', ts, timestamptz '2000-01-01')`;

    await tx.execute(sql`
      insert into host_samples (ts, interval_s, cpu_pct, mem_used, mem_total, load1, temp_c)
      select ${bucket}, 300, avg(cpu_pct), avg(mem_used)::bigint, max(mem_total), avg(load1), avg(temp_c)
      from host_samples where interval_s = 30 and ts < ${cutoff} group by 1`);
    await tx.execute(sql`delete from host_samples where interval_s = 30 and ts < ${cutoff}`);

    await tx.execute(sql`
      insert into container_samples (ts, interval_s, name, cpu_pct, mem_used, mem_limit, net_rx, net_tx)
      select ${bucket}, 300, name, avg(cpu_pct), avg(mem_used)::bigint, max(mem_limit), avg(net_rx), avg(net_tx)
      from container_samples where interval_s = 30 and ts < ${cutoff} group by 1, name`);
    await tx.execute(sql`delete from container_samples where interval_s = 30 and ts < ${cutoff}`);

    await tx.execute(sql`delete from host_samples where ts < now() - interval '${sql.raw(ROLLUP_KEEP)}'`);
    await tx.execute(sql`delete from container_samples where ts < now() - interval '${sql.raw(ROLLUP_KEEP)}'`);
  });
  console.log("[server.rollup-samples] done");
}
