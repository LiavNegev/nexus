import type { Metadata } from "next";
import { getStoreOverview } from "@/lib/apps-api";
import { requireUser } from "@/lib/session";
import { AppStore } from "./app-store";

export const metadata: Metadata = { title: "Apps" };

export default async function AppsPage() {
  await requireUser();
  return <AppStore initial={await getStoreOverview()} />;
}
