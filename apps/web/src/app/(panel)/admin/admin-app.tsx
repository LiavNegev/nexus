"use client";

import { useTranslations } from "next-intl";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { AuditTab } from "./audit-tab";
import { InvitesPanel as InvitesTab } from "../settings/invites-panel";
import { UsersTab } from "./users-tab";

type Tab = "users" | "invites" | "audit";
const TABS: Tab[] = ["users", "invites", "audit"];

export function AdminApp({ currentUserId }: { currentUserId: string }) {
  const t = useTranslations("admin");
  const [tab, setTab] = useRemembered<Tab>("admin.tab", "users", TABS);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="type-page-title">{t("title")}</h1>
      <div className="flex self-start rounded-full border border-border bg-surface p-0.5" role="tablist">
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn("cursor-pointer glow rounded-full px-4 py-1.5 text-sm font-medium transition", tab === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {t(`tabs.${value}`)}
          </button>
        ))}
      </div>
      {tab === "users" && <UsersTab currentUserId={currentUserId} />}
      {tab === "invites" && <InvitesTab />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}
