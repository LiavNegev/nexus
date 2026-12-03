import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerOverview } from "@/lib/server-data";
import { requireAdmin } from "@/lib/session";
import { ServerDashboard } from "./server-dashboard";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.server.name") };
}

export default async function ServerPage() {
  await requireAdmin();
  return <ServerDashboard initial={await getServerOverview()} />;
}
