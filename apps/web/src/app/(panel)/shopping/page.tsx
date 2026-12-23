import { ensureDefaultCategories, getShoppingData } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getLocale } from "next-intl/server";
import { requireModulePage } from "@/lib/module-page";
import { ShoppingApp } from "./shopping-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.shopping.name") };
}

async function ShoppingPage({ searchParams }: { searchParams: Promise<{ instance?: string }> }) {
  const { access, view } = await requireModulePage("shopping", (await searchParams).instance);
  const db = getDb();
  await ensureDefaultCategories(db, access.ownerId, await getLocale());
  return <ShoppingApp initial={await getShoppingData(db, access.ownerId)} view={view} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(ShoppingPage, <Skeleton />);
