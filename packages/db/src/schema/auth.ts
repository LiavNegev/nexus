import { boolean, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

// Tables used by better-auth. Column names follow its core schema.

export type UserRole = "admin" | "member";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** "admin" can manage users, invites and the system modules (server, app store). */
  role: text("role").$type<UserRole>().notNull().default("member"),
  /** UI language; null = use the browser cookie / default (he). */
  locale: text("locale").$type<"he" | "en">(),
  /** "system" follows the device setting. */
  theme: text("theme").$type<"system" | "light" | "dark">().notNull().default("system"),
  /**
   * Optional handle shown next to the display name (settings, ADR-021). Stored lower-case;
   * unique when set. Not used to sign in.
   */
  username: text("username"),
  /** Display preferences (ADR-021): 24h or 12h clock, numeric date order, first day of the week. */
  timeFormat: text("time_format").$type<"24h" | "12h">().notNull().default("24h"),
  dateFormat: text("date_format").$type<"dmy" | "mdy" | "ymd">().notNull().default("dmy"),
  weekStart: text("week_start").$type<"sunday" | "monday">().notNull().default("sunday"),
  /** Two-step sign-in (TOTP) is on. Set by better-auth's two-factor plugin once a code is verified. */
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("user_username_idx").on(t.username)]);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * better-auth two-factor plugin (ADR-018). `secret` and `backupCodes` are encrypted by better-auth
 * with BETTER_AUTH_SECRET; this table never holds them in clear text. `verified` stays false
 * between "turn on" and the first correct code, so an unfinished setup never blocks sign-in.
 */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (table) => [index("two_factor_user_id_idx").on(table.userId), index("two_factor_secret_idx").on(table.secret)],
);

/**
 * TOTP codes already used, so a code cannot be replayed inside its ~90 s validity window
 * (ASVS 2.8.4; better-auth does not track this). Claimed atomically before a code is checked;
 * rows expire after two minutes and are swept on the next claim.
 */
export const totpUsedCode = pgTable(
  "totp_used_code",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.code] })],
);
