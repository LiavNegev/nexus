import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export type CalendarAccountStatus = "needs_auth" | "connected" | "error";

/**
 * One Google connection per user. The OAuth client and tokens are stored
 * encrypted (see packages/core/src/crypto.ts), never in plain text.
 */
export const calendarAccounts = pgTable(
  "calendar_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientIdEnc: text("client_id_enc").notNull(),
    clientSecretEnc: text("client_secret_enc").notNull(),
    /** Must match a redirect URI registered on the Google OAuth client. */
    redirectUri: text("redirect_uri").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    accessTokenEnc: text("access_token_enc"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    status: text("status").$type<CalendarAccountStatus>().notNull().default("needs_auth"),
    lastError: text("last_error"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("calendar_accounts_user_idx").on(t.userId)],
);

export const calendars = pgTable(
  "calendars",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    googleId: text("google_id").notNull(),
    name: text("name").notNull(),
    color: text("color"),
    isPrimary: boolean("is_primary").notNull().default(false),
    /** Whether events can be created and edited ("owner" or "writer" in Google). */
    writable: boolean("writable").notNull().default(false),
    /** Shown in the panel. */
    selected: boolean("selected").notNull().default(true),
    /** Last full refresh of this calendar's events. */
    fullSyncAt: timestamp("full_sync_at", { withTimezone: true }),
    /** Last successful sync of any kind. */
    syncedAt: timestamp("synced_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("calendars_account_google_idx").on(t.accountId, t.googleId)],
);

/** Local copy of Google events (recurring events are stored as their individual occurrences). */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    calendarId: uuid("calendar_id")
      .notNull()
      .references(() => calendars.id, { onDelete: "cascade" }),
    googleId: text("google_id").notNull(),
    title: text("title").notNull().default(""),
    description: text("description"),
    location: text("location"),
    allDay: boolean("all_day").notNull().default(false),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    /** Exclusive end. */
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    /** For all-day events: first day and the day after the last, as YYYY-MM-DD. */
    startDate: text("start_date"),
    endDate: text("end_date"),
    /** Set on occurrences of a recurring event: the id of the series. */
    recurringEventId: text("recurring_event_id"),
    htmlLink: text("html_link"),
    /** Google event color ("1".."11"); null means the calendar's own color. */
    colorId: text("color_id"),
  },
  (t) => [
    uniqueIndex("calendar_events_calendar_google_idx").on(t.calendarId, t.googleId),
    index("calendar_events_range_idx").on(t.calendarId, t.startAt),
  ],
);
