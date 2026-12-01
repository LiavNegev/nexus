import { ensureDefaultCategories, getShoppingData } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { requireUser } from "@/lib/session";
import { ShoppingApp } from "./shopping-app";

export const metadata: Metadata = { title: "Shopping" };

export default async function ShoppingPage() {
  const user = await requireUser();
  const db = getDb();
  await ensureDefaultCategories(db, user.id, await getLocale());
  return <ShoppingApp initial={await getShoppingData(db, user.id)} />;
}
