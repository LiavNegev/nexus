import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getStoreOverview } from "@/lib/apps-api";
import { requireAdmin } from "@/lib/session";
import { AppStore } from "./app-store";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.apps.name") };
}

export default async function AppsPage() {
  await requireAdmin();
  return <AppStore initial={await getStoreOverview()} />;
}
