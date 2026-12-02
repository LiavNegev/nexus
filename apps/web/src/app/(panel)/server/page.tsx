import type { Metadata } from "next";
import { getServerOverview } from "@/lib/server-data";
import { requireAdmin } from "@/lib/session";
import { ServerDashboard } from "./server-dashboard";

export const metadata: Metadata = { title: "Server" };

export default async function ServerPage() {
  await requireAdmin();
  return <ServerDashboard initial={await getServerOverview()} />;
}
