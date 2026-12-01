import { modules } from "@panel/core/modules";
import { countUnread } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/session";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const unreadCount = await countUnread(getDb(), user.id);

  return (
    <AppShell modules={modules} userName={user.name} unreadCount={unreadCount}>
      {children}
    </AppShell>
  );
}
