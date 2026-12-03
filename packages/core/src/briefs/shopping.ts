import type { Database } from "@panel/db";
import { getShoppingData } from "../shopping-store";
import { emptyBrief, fitItems, type Brief, type BriefContext } from "./types";

export async function shoppingBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  const data = await getShoppingData(db, ctx.ownerId, ctx.now);
  // "needed" = still to buy; items already in the cart are not counted.
  const needed = data.items.filter((i) => i.state === "needed");
  const { items, more } = fitItems(needed);
  return emptyBrief("shopping", href, {
    figures: [{ key: "toBuy", value: needed.length, unit: "count" }],
    items: items.map((i) => ({ text: i.name, meta: i.quantity, tone: null })),
    more,
    updatedAt: ctx.now.toISOString(),
  });
}
