import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { ShoppingItemState } from "@panel/db/schema";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { AUTO_FINISH_AFTER_MS, computeReminder, learnCycleDays, snoozeUntil } from "./shopping";
import { guessCategoryEmoji, guessItemEmoji } from "./shopping-emoji";

const { shoppingCategories: categories, shoppingItems: items, shoppingPurchases: purchases } = schema;

export interface ShoppingCategoryView {
  id: string;
  name: string;
  /** Emoji the user chose, or null when it is guessed. */
  emoji: string | null;
  /** What to show: the chosen emoji, or the guess from the name. */
  displayEmoji: string;
  sortOrder: number;
}

export interface ShoppingItemView {
  id: string;
  name: string;
  /** Emoji the user chose, or null when it is guessed. */
  emoji: string | null;
  /** What to show: the chosen emoji, the guess from the name, or nothing. */
  displayEmoji: string | null;
  categoryId: string | null;
  quantity: string | null;
  state: ShoppingItemState;
  /** Fixed cycle set by the user, if any. */
  fixedCycleDays: number | null;
  /** Cycle learned from history, if there is enough of it. */
  learnedCycleDays: number | null;
  lastPurchasedAt: string | null;
  purchaseCount: number;
  dueAt: string | null;
  /** Not on the list and its reminder time has passed. */
  isDue: boolean;
}

export interface ShoppingData {
  categories: ShoppingCategoryView[];
  items: ShoppingItemView[];
}

// Default store sections, created the first time a user opens the module.
const DEFAULT_CATEGORIES: Record<string, string[]> = {
  he: ["ירקות ופירות", "מוצרי חלב וביצים", "בשר ודגים", "לחם ומאפים", "מזווה", "קפואים", "משקאות", "ניקיון", "טיפוח והיגיינה", "אחר"],
  en: ["Produce", "Dairy and eggs", "Meat and fish", "Bakery", "Pantry", "Frozen", "Drinks", "Cleaning", "Personal care", "Other"],
};

export async function ensureDefaultCategories(db: Database, userId: string, locale: string): Promise<void> {
  const [existing] = await db.select({ id: categories.id }).from(categories).where(eq(categories.userId, userId)).limit(1);
  if (existing) return;
  const names = DEFAULT_CATEGORIES[locale] ?? DEFAULT_CATEGORIES.en!;
  await db.insert(categories).values(names.map((name, index) => ({ userId, name, sortOrder: index })));
}

export async function getShoppingData(db: Database, userId: string, now = new Date()): Promise<ShoppingData> {
  const [categoryRows, itemRows, purchaseRows] = await Promise.all([
    db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select().from(items).where(eq(items.userId, userId)).orderBy(asc(items.name)),
    db
      .select({ itemId: purchases.itemId, purchasedAt: purchases.purchasedAt })
      .from(purchases)
      .where(eq(purchases.userId, userId)),
  ]);

  const history = new Map<string, Date[]>();
  for (const row of purchaseRows) {
    const list = history.get(row.itemId) ?? [];
    list.push(row.purchasedAt);
    history.set(row.itemId, list);
  }

  return {
    categories: categoryRows.map(({ id, name, emoji, sortOrder }) => ({ id, name, emoji, displayEmoji: emoji ?? guessCategoryEmoji(name), sortOrder })),
    items: itemRows.map((item) => {
      const dates = history.get(item.id) ?? [];
      const learnedCycleDays = learnCycleDays(dates);
      const reminder = computeReminder({
        cycleDays: item.cycleDays,
        learnedCycleDays,
        lastPurchasedAt: item.lastPurchasedAt,
        snoozedUntil: item.snoozedUntil,
      });
      return {
        id: item.id,
        name: item.name,
        emoji: item.emoji,
        displayEmoji: item.emoji ?? guessItemEmoji(item.name),
        categoryId: item.categoryId,
        quantity: item.quantity,
        state: item.state,
        fixedCycleDays: item.cycleDays,
        learnedCycleDays,
        lastPurchasedAt: item.lastPurchasedAt?.toISOString() ?? null,
        purchaseCount: dates.length,
        dueAt: reminder.dueAt?.toISOString() ?? null,
        isDue: item.state === "off" && reminder.dueAt !== null && reminder.dueAt <= now,
      };
    }),
  };
}

export interface ItemInput {
  name: string;
  emoji?: string | null;
  categoryId?: string | null;
  quantity?: string | null;
  cycleDays?: number | null;
}

/**
 * Puts an item on the list. A name that already exists in the catalog
 * (ignoring case) is reused, so typing "milk" again does not create a duplicate.
 */
export async function addToList(db: Database, userId: string, input: ItemInput): Promise<string> {
  const name = input.name.trim();
  const [existing] = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), sql`lower(${items.name}) = lower(${name})`))
    .limit(1);

  if (existing) {
    await db
      .update(items)
      .set({
        state: existing.state === "in_cart" ? "in_cart" : "needed",
        quantity: input.quantity !== undefined ? input.quantity : existing.quantity,
        categoryId: input.categoryId !== undefined && input.categoryId !== null ? input.categoryId : existing.categoryId,
        snoozedUntil: null,
      })
      .where(eq(items.id, existing.id));
    return existing.id;
  }

  const [created] = await db
    .insert(items)
    .values({
      userId,
      name,
      emoji: input.emoji ?? null,
      categoryId: input.categoryId ?? null,
      quantity: input.quantity ?? null,
      cycleDays: input.cycleDays ?? null,
      state: "needed",
    })
    .returning({ id: items.id });
  return created!.id;
}

export interface ItemPatch {
  name?: string;
  /** null goes back to the automatic emoji. */
  emoji?: string | null;
  categoryId?: string | null;
  quantity?: string | null;
  cycleDays?: number | null;
  state?: ShoppingItemState;
}

export async function updateItem(db: Database, userId: string, id: string, patch: ItemPatch): Promise<boolean> {
  const set: Partial<typeof items.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.emoji !== undefined) set.emoji = patch.emoji;
  if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
  if (patch.quantity !== undefined) set.quantity = patch.quantity;
  if (patch.cycleDays !== undefined) set.cycleDays = patch.cycleDays;
  if (patch.state !== undefined) {
    set.state = patch.state;
    set.checkedAt = patch.state === "in_cart" ? new Date() : null;
    if (patch.state === "needed") set.snoozedUntil = null;
  }
  if (Object.keys(set).length === 0) return true;
  const updated = await db
    .update(items)
    .set(set)
    .where(and(eq(items.id, id), eq(items.userId, userId)))
    .returning({ id: items.id });
  return updated.length > 0;
}

export async function deleteItem(db: Database, userId: string, id: string): Promise<void> {
  await db.delete(items).where(and(eq(items.id, id), eq(items.userId, userId)));
}

/** "I still have it": hides the reminder for a while. */
export async function snoozeItem(db: Database, userId: string, id: string, now = new Date()): Promise<boolean> {
  const data = await getShoppingData(db, userId, now);
  const item = data.items.find((candidate) => candidate.id === id);
  if (!item) return false;
  const until = snoozeUntil(item.fixedCycleDays ?? item.learnedCycleDays, now);
  await db.update(items).set({ snoozedUntil: until }).where(and(eq(items.id, id), eq(items.userId, userId)));
  return true;
}

/**
 * Ends the shopping trip: every item in the cart is recorded as bought and
 * leaves the list. Returns how many items were recorded.
 */
export async function finishTrip(db: Database, userId: string, now = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const inCart = await tx
      .select()
      .from(items)
      .where(and(eq(items.userId, userId), eq(items.state, "in_cart")));
    if (inCart.length === 0) return 0;
    await tx.insert(purchases).values(
      inCart.map((item) => ({
        itemId: item.id,
        userId,
        quantity: item.quantity,
        purchasedAt: item.checkedAt ?? now,
      })),
    );
    for (const item of inCart) {
      await tx
        .update(items)
        .set({ state: "off", checkedAt: null, quantity: null, snoozedUntil: null, lastPurchasedAt: item.checkedAt ?? now })
        .where(eq(items.id, item.id));
    }
    return inCart.length;
  });
}

/** Closes trips that were never finished by hand. Returns the user ids affected. */
export async function finishAbandonedTrips(db: Database, now = new Date()): Promise<string[]> {
  const cutoff = new Date(now.getTime() - AUTO_FINISH_AFTER_MS);
  const active = await db
    .select({ userId: items.userId, lastCheck: sql<Date>`max(${items.checkedAt})` })
    .from(items)
    .where(eq(items.state, "in_cart"))
    .groupBy(items.userId);
  const stale = active.filter((row) => row.lastCheck === null || new Date(row.lastCheck) < cutoff).map((row) => row.userId);
  for (const userId of stale) await finishTrip(db, userId, now);
  return stale;
}

// ----- categories -----

export async function createCategory(db: Database, userId: string, name: string): Promise<string> {
  const [last] = await db
    .select({ max: sql<number>`coalesce(max(${categories.sortOrder}), -1)` })
    .from(categories)
    .where(eq(categories.userId, userId));
  const [created] = await db
    .insert(categories)
    .values({ userId, name: name.trim(), sortOrder: Number(last?.max ?? -1) + 1 })
    .returning({ id: categories.id });
  return created!.id;
}

export interface CategoryPatch {
  name?: string;
  /** null goes back to the automatic emoji. */
  emoji?: string | null;
}

export async function updateCategory(db: Database, userId: string, id: string, patch: CategoryPatch): Promise<void> {
  const set: Partial<typeof categories.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.emoji !== undefined) set.emoji = patch.emoji;
  if (Object.keys(set).length === 0) return;
  await db
    .update(categories)
    .set(set)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)));
}

export async function deleteCategory(db: Database, userId: string, id: string): Promise<void> {
  await db.delete(categories).where(and(eq(categories.id, id), eq(categories.userId, userId)));
}

/** Saves the walking order of the store: `orderedIds` from first section to last. */
export async function reorderCategories(db: Database, userId: string, orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const owned = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, userId), inArray(categories.id, orderedIds)));
  const ownedIds = new Set(owned.map((row) => row.id));
  await db.transaction(async (tx) => {
    let position = 0;
    for (const id of orderedIds) {
      if (!ownedIds.has(id)) continue;
      await tx.update(categories).set({ sortOrder: position++ }).where(eq(categories.id, id));
    }
  });
}

/** Items whose reminder time has passed, for the daily notification. */
export async function dueItemNames(db: Database, userId: string, now = new Date()): Promise<string[]> {
  const data = await getShoppingData(db, userId, now);
  return data.items.filter((item) => item.isDue).map((item) => item.name);
}

// Exported for the worker's cleanup of very old history.
export async function deleteOldPurchases(db: Database, olderThan: Date): Promise<void> {
  await db.delete(purchases).where(lt(purchases.purchasedAt, olderThan));
}
