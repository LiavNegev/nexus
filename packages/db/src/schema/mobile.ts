import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { session, user } from "./auth";

/**
 * Pending two-step sign-ins from the Android app (ADR-025). The challenge itself is only ever
 * held by the app; we keep its sha256, so a database leak cannot be replayed. Single use,
 * 5 minutes, and burned after 5 wrong codes.
 */
export const mobileLoginChallenges = pgTable(
  "mobile_login_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeHash: text("challenge_hash").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mobile_login_challenges_hash_idx").on(t.challengeHash), index("mobile_login_challenges_expires_idx").on(t.expiresAt)],
);

/**
 * One row per app session that registered for push (ADR-025). Tied to the session row, so signing
 * out or revoking the session removes the device and its token with it.
 */
export const mobileDevices = pgTable(
  "mobile_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull().references(() => session.id, { onDelete: "cascade" }),
    platform: text("platform").$type<"android">().notNull().default("android"),
    pushToken: text("push_token").notNull(),
    appVersionCode: integer("app_version_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mobile_devices_session_idx").on(t.sessionId), index("mobile_devices_user_idx").on(t.userId)],
);
