import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerOverview } from "@/lib/server-data";
import { requireAdmin } from "@/lib/session";
import { ServerDashboard } from "./server-dashboard";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.server.name") };
}

async function ServerPage() {
  await requireAdmin();
  return <ServerDashboard initial={await getServerOverview()} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(ServerPage, <Skeleton />);
