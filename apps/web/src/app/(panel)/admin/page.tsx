import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { AdminApp } from "./admin-app";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const user = await requireAdmin();
  return <AdminApp currentUserId={user.id} />;
}
