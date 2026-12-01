import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * installing - the agent is installing it right now (or the job is queued)
 * running    - installed and its containers are up
 * stopped    - installed, stopped on purpose
 * failed     - the last install or action failed (see the job)
 */
export type AppInstallStatus = "installing" | "running" | "stopped" | "failed";

/** An app from the catalog that the panel installed. One per catalog app. */
export const appInstalls = pgTable(
  "app_installs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Catalog id, e.g. "seerr". */
    appId: text("app_id").notNull(),
    status: text("status").$type<AppInstallStatus>().notNull().default("installing"),
    /** The user's non-secret field choices. Secrets live only in the compose file on disk. */
    fieldValues: jsonb("field_values").$type<Record<string, string | number | boolean>>().notNull().default({}),
    /** Host ports the agent assigned, by port name ("web", ...). */
    ports: jsonb("ports").$type<Record<string, number>>().notNull().default({}),
    installedAt: timestamp("installed_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("app_installs_app_idx").on(t.appId)],
);

export type AppJobAction = "install" | "start" | "stop" | "restart" | "update" | "uninstall";
export type AppJobStatus = "queued" | "running" | "done" | "failed";

/**
 * Work for the app agent. A job carries intent only (which catalog app, which
 * action, the user's field values): the agent builds everything else from its
 * own copy of the catalog, so writing to this table can never run arbitrary containers.
 */
export const appJobs = pgTable(
  "app_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    appId: text("app_id").notNull(),
    action: text("action").$type<AppJobAction>().notNull(),
    /** install: { fields, port }. uninstall: { deleteData }. Passwords are scrubbed once read. */
    options: jsonb("options").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").$type<AppJobStatus>().notNull().default("queued"),
    /** Output of the docker commands, for the live log in the UI. */
    log: text("log").notNull().default(""),
    error: text("error"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("app_jobs_status_idx").on(t.status, t.requestedAt), index("app_jobs_app_idx").on(t.appId, t.requestedAt)],
);
