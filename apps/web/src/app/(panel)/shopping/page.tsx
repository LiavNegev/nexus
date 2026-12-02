import { ensureDefaultCategories, getShoppingData } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { requireModulePage } from "@/lib/module-page";
import { ShoppingApp } from "./shopping-app";

export const metadata: Metadata = { title: "Shopping" };

export default async function ShoppingPage({ searchParams }: { searchParams: Promise<{ instance?: string }> }) {
  const { access, view } = await requireModulePage("shopping", (await searchParams).instance);
  const db = getDb();
  await ensureDefaultCategories(db, access.ownerId, await getLocale());
  return <ShoppingApp initial={await getShoppingData(db, access.ownerId)} view={view} />;
}
