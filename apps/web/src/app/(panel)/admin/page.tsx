import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/session";
import { AdminApp } from "./admin-app";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("nav.admin") };
}

export default async function AdminPage() {
  const user = await requireAdmin();
  return <AdminApp currentUserId={user.id} />;
}
