import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getStoreOverview } from "@/lib/apps-api";
import { requireAdmin } from "@/lib/session";
import { AppStore } from "./app-store";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.apps.name") };
}

async function AppsPage() {
  await requireAdmin();
  return <AppStore initial={await getStoreOverview()} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(AppsPage, <Skeleton />);
