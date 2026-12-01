import { sql } from "drizzle-orm";
import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** Store sections ("Dairy", "Cleaning"...). `sortOrder` is the order you walk the store in. */
export const shoppingCategories = pgTable(
  "shopping_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Emoji chosen by the user. Null = guessed from the name. */
    emoji: text("emoji"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("shopping_categories_user_idx").on(t.userId, t.sortOrder)],
);

/**
 * off     - known item, not on the list
 * needed  - on the shopping list
 * in_cart - checked off during the current trip, not yet recorded as bought
 */
export type ShoppingItemState = "off" | "needed" | "in_cart";

/** The catalog of everything you buy. An item is on the list when its state is not "off". */
export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Emoji chosen by the user. Null = guessed from the name. */
    emoji: text("emoji"),
    categoryId: uuid("category_id").references(() => shoppingCategories.id, { onDelete: "set null" }),
    /** Free text shown next to the name on the list, e.g. "2" or "1 kg". */
    quantity: text("quantity"),
    /** Fixed reminder cycle in days. When null, the cycle is learned from purchase history. */
    cycleDays: integer("cycle_days"),
    state: text("state").$type<ShoppingItemState>().notNull().default("off"),
    /** When the item was checked off during the current trip. */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    lastPurchasedAt: timestamp("last_purchased_at", { withTimezone: true }),
    /** "I still have it": no reminder before this time. */
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("shopping_items_user_name_idx").on(t.userId, sql`lower(${t.name})`),
    index("shopping_items_user_state_idx").on(t.userId, t.state),
  ],
);

/** One row each time an item was bought. Drives the learned reminder cycle. */
export const shoppingPurchases = pgTable(
  "shopping_purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => shoppingItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    quantity: text("quantity"),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("shopping_purchases_item_idx").on(t.itemId, t.purchasedAt)],
);
