import type { Metadata } from "next";
import { getStoreOverview } from "@/lib/apps-api";
import { requireAdmin } from "@/lib/session";
import { AppStore } from "./app-store";

export const metadata: Metadata = { title: "Apps" };

export default async function AppsPage() {
  await requireAdmin();
  return <AppStore initial={await getStoreOverview()} />;
}
