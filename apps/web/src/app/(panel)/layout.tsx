import { modules } from "@panel/core/modules";
import { availableNav } from "@panel/core/nav";
import { countUnread } from "@panel/core/notifications";
import { visibleNav } from "@panel/core/preferences";
import { getNavPrefs } from "@panel/core/preferences-store";
import { getDb } from "@panel/db";
import type { ReactNode } from "react";
import { DisplayPrefsProvider } from "@/components/display-prefs";
import { AppShell } from "@/components/app-shell";
import { GlowTracker } from "@/components/glow-tracker";
import { requireUser } from "@/lib/session";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // System modules (server, apps) are admin-only: members never see them in the nav.
  const visibleModules = modules.filter((m) => m.kind === "shareable" || user.role === "admin");
  const isAdmin = user.role === "admin";
  const [unreadCount, nav] = await Promise.all([countUnread(getDb(), user.id), getNavPrefs(getDb(), user.id)]);

  return (
    <AppShell modules={visibleModules} userName={user.name} unreadCount={unreadCount} isAdmin={isAdmin} bar={visibleNav(nav, availableNav(isAdmin))}>
      <GlowTracker />
      <DisplayPrefsProvider value={{ timeFormat: user.timeFormat, dateFormat: user.dateFormat, weekStart: user.weekStart }}>{children}</DisplayPrefsProvider>
    </AppShell>
  );
}
