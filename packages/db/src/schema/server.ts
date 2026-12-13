import { bigint, index, integer, pgTable, primaryKey, real, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

// Time series written by the worker. Rows start at 30-second resolution and are
// later rolled up to 5-minute averages (`intervalS` says which one a row is).

export const hostSamples = pgTable(
  "host_samples",
  {
    ts: timestamp("ts", { withTimezone: true }).notNull(),
    intervalS: integer("interval_s").notNull().default(30),
    cpuPct: real("cpu_pct"),
    memUsed: bigint("mem_used", { mode: "number" }),
    memTotal: bigint("mem_total", { mode: "number" }),
    load1: real("load1"),
    tempC: real("temp_c"),
  },
  (t) => [index("host_samples_ts_idx").on(t.ts)],
);

export const containerSamples = pgTable(
  "container_samples",
  {
    ts: timestamp("ts", { withTimezone: true }).notNull(),
    intervalS: integer("interval_s").notNull().default(30),
    /** Container name: stable across re-creation, unlike the id. */
    name: text("name").notNull(),
    /** Percent of one CPU core, like `docker stats` (can exceed 100). */
    cpuPct: real("cpu_pct"),
    memUsed: bigint("mem_used", { mode: "number" }),
    memLimit: bigint("mem_limit", { mode: "number" }),
    /** Bytes per second. */
    netRx: real("net_rx"),
    netTx: real("net_tx"),
  },
  (t) => [index("container_samples_name_ts_idx").on(t.name, t.ts)],
);

/**
 * The last update check of each container's image, written by the worker. One row per
 * container name; rows of containers that no longer exist are removed on each run.
 */
export const imageUpdateChecks = pgTable("image_update_checks", {
  containerName: text("container_name").primaryKey(),
  image: text("image").notNull(),
  /** Local image the check was made for: a newer pull or update makes the row stale. */
  imageId: text("image_id").notNull(),
  /** "current" | "available" | "unknown" (built locally, pinned, or the registry failed). */
  status: text("status").notNull(),
  remoteDigest: text("remote_digest"),
  error: text("error"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Server issues a user has acknowledged. An acknowledgement holds for one state of the issue
 * (its signature: exit code and run, image digest, ...) up to the severity it had: when the
 * issue changes or gets worse it no longer matches and shows as active again. Time alone never
 * brings it back. Rows of issues that are gone are pruned when the user next loads the page.
 */
export const serverIssueAcks = pgTable(
  "server_issue_acks",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Which issue: "<kind>:<container or disk>", e.g. "crashed:mc-fans-backup". */
    issueKey: text("issue_key").notNull(),
    signature: text("signature").notNull(),
    /** "critical" | "warning" | "info" at the time of the acknowledgement. */
    severity: text("severity").notNull(),
    ackedAt: timestamp("acked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.issueKey] })],
);
