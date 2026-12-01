import type { Metadata } from "next";
import { getServerOverview } from "@/lib/server-data";
import { ServerDashboard } from "./server-dashboard";

export const metadata: Metadata = { title: "Server" };

export default async function ServerPage() {
  return <ServerDashboard initial={await getServerOverview()} />;
}
