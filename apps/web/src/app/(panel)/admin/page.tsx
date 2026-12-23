import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/session";
import { AdminApp } from "./admin-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("nav.admin") };
}

async function AdminPage() {
  const user = await requireAdmin();
  return <AdminApp currentUserId={user.id} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(AdminPage, <Skeleton />);
