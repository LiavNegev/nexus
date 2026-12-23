import { getApp } from "@panel/core/apps/catalog";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getStoreOverview } from "@/lib/apps-api";
import { requireAdmin } from "@/lib/session";
import { AppDetail } from "./app-detail";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: getApp((await params).id)?.name ?? (await getTranslations())("modules.apps.name") };
}

async function AppPage({ params }: Props) {
  await requireAdmin();
  const app = getApp((await params).id);
  if (!app) notFound();
  return <AppDetail appId={app.id} initial={await getStoreOverview()} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(AppPage, <Skeleton />);
