import { bigserial, index, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user, type UserRole } from "./auth";

/**
 * Modules every user owns one instance of (their own data, settings and integration secrets
 * hang off it). System modules (server, apps) are not here: they belong to the host and are
 * admin-only.
 */
export const INSTANCE_MODULES = ["shopping", "calendar", "tasks", "finance", "nutrition", "smartHome", "printer"] as const;
export type InstanceModule = (typeof INSTANCE_MODULES)[number];

/**
 * The instances that can be shared (ADR-022). Finances, nutrition and the printer are private
 * for now: the owner decided they are not shareable.
 */
export const SHAREABLE_MODULES = ["shopping", "calendar", "tasks", "smartHome"] as const satisfies readonly InstanceModule[];
export type ShareableModule = (typeof SHAREABLE_MODULES)[number];

export type SharePermission = "view" | "edit";

/**
 * One shareable thing a user owns, e.g. "my shopping list" or "my Home Assistant".
 *
 * v2 rule (ADR-003a): one instance per owner and module. The module's data tables stay
 * keyed by the owner's user_id, so access is resolved as instance -> owner_id and the
 * existing data is never rewritten. A later version can allow several instances per
 * module by adding instance_id to the data tables.
 */
export const moduleInstances = pgTable(
  "module_instances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    module: text("module").$type<InstanceModule>().notNull(),
    /** Display name chosen by the owner; null = the module's translated name. */
    name: text("name"),
    /** Non-secret per-instance settings (e.g. Home Assistant URL, printer entity prefix). */
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("module_instances_owner_module_idx").on(t.ownerId, t.module)],
);

/**
 * The owner gave `granteeId` view or edit access to one item of an instance (ADR-022).
 *
 * `itemKey` says which item: null = the whole instance (the shopping list, the smart home, or
 * every calendar / task list, including ones added later); otherwise one calendar
 * (`calendars.id`) or one Google task list (its Google id). One row per item and grantee.
 */
export const shares = pgTable(
  "shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    instanceId: uuid("instance_id")
      .notNull()
      .references(() => moduleInstances.id, { onDelete: "cascade" }),
    itemKey: text("item_key"),
    granteeId: text("grantee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    permission: text("permission").$type<SharePermission>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // NULLS NOT DISTINCT: at most one whole-instance share per grantee as well.
    unique("shares_instance_item_grantee_key").on(t.instanceId, t.itemKey, t.granteeId).nullsNotDistinct(),
    index("shares_grantee_idx").on(t.granteeId),
  ],
);

/** Single-use invitation. Only a SHA-256 hash of the token is stored. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Optional: when set, only this e-mail can use the invite. */
    email: text("email"),
    tokenHash: text("token_hash").notNull(),
    role: text("role").$type<UserRole>().notNull().default("member"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedBy: text("used_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invites_token_hash_idx").on(t.tokenHash)],
);

/**
 * Secrets that belong to an instance (Home Assistant token, Bambu access code), encrypted
 * with APP_ENCRYPTION_KEY (packages/core/src/crypto.ts). Never returned to clients.
 */
export const integrationSecrets = pgTable(
  "integration_secrets",
  {
    instanceId: uuid("instance_id")
      .notNull()
      .references(() => moduleInstances.id, { onDelete: "cascade" }),
    /** e.g. "ha_token", "bambu_access_code". */
    kind: text("kind").notNull(),
    valueEnc: text("value_enc").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("integration_secrets_instance_kind_idx").on(t.instanceId, t.kind)],
);

/** Append-only record of sensitive actions. `meta` must never hold secrets. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    /** Dotted verb, e.g. "auth.sign_in", "share.create", "finance.credentials_update". */
    action: text("action").notNull(),
    /** What it acted on, e.g. "instance:<uuid>" or "container:jellyfin". */
    target: text("target"),
    meta: jsonb("meta").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    ip: text("ip"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_at_idx").on(t.at), index("audit_log_actor_idx").on(t.actorId, t.at)],
);

/**
 * Spaces were removed (ADR-022). Migration 0014 copied any saved space and its current layout
 * here before dropping the spaces tables, so nothing was lost; nothing reads this table.
 */
export const retiredSpaces = pgTable("retired_spaces", {
  id: uuid("id").primaryKey(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  layout: jsonb("layout").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  retiredAt: timestamp("retired_at", { withTimezone: true }).notNull().defaultNow(),
});
