import { getApp } from "@panel/core/apps/catalog";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getStoreOverview } from "@/lib/apps-api";
import { requireAdmin } from "@/lib/session";
import { AppDetail } from "./app-detail";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: getApp((await params).id)?.name ?? "Apps" };
}

export default async function AppPage({ params }: Props) {
  await requireAdmin();
  const app = getApp((await params).id);
  if (!app) notFound();
  return <AppDetail appId={app.id} initial={await getStoreOverview()} />;
}
