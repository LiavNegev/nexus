import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { session, user } from "./auth";

export type NotificationSeverity = "info" | "warning" | "critical";

/**
 * In-panel notification center. Every module writes here.
 * `kind` is a translation key (e.g. "server.containerDown") and `params`
 * are the values interpolated into it, so the same row renders in any language.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    module: text("module").notNull(),
    severity: text("severity").$type<NotificationSeverity>().notNull().default("info"),
    kind: text("kind").notNull(),
    params: jsonb("params").$type<Record<string, string | number>>().notNull().default({}),
    link: text("link"),
    // While an unread notification with the same key exists, no duplicate is created.
    dedupeKey: text("dedupe_key"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_user_dedupe_idx").on(t.userId, t.dedupeKey),
  ],
);

/** What the user arranged in Settings; shapes and defaults live in packages/core/src/preferences.ts. */
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Bottom bar: order and hidden items. Null = the default bar. */
  navigation: jsonb("navigation").$type<Record<string, unknown>>(),
  /** Notification toggles, meal times and lead times. Null = the defaults. */
  notifications: jsonb("notifications").$type<Record<string, unknown>>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One browser that asked for web push. Goes away with its session, so signing out stops it. */
export const webPushSubscriptions = pgTable(
  "web_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("web_push_subscriptions_endpoint_idx").on(t.endpoint), index("web_push_subscriptions_user_idx").on(t.userId)],
);

/** Small key/value store for process state such as the worker heartbeat. */
export const systemState = pgTable(
  "system_state",
  {
    key: text("key").notNull(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("system_state_key_idx").on(t.key)],
);
