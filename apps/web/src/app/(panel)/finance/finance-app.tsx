"use client";

import type { ProviderDefinition } from "@panel/core/finance";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { SharedBanner } from "@/components/shared-banner";
import { dropUrlChoice, useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { isOwner, type InstanceView } from "@/lib/instance";
import type { FinanceState } from "@/lib/finance-api";
import { Connections } from "./connections";
import { Overview } from "./overview";
import { useFinance } from "./use-finance";

type Tab = "overview" | "connections";
const TABS: Tab[] = ["overview", "connections"];

export function FinanceApp({ initial, providers, initialTab, instance }: { initial: FinanceState; providers: ProviderDefinition[]; initialTab: Tab; instance: InstanceView }) {
  const t = useTranslations("finance");
  const tModule = useTranslations("modules.finance");
  const finance = useFinance(initial, instance.instanceId);
  const owner = isOwner(instance);
  const [savedTab, setSavedTab] = useRemembered<Tab>("finance.tab", "overview", TABS);
  // A link to the connections (?tab=) wins until the user picks a tab.
  const [linked, setLinked] = useState(initialTab !== "overview");
  const tab = linked ? initialTab : savedTab;
  const setTab = (next: Tab) => {
    setLinked(false);
    setSavedTab(next);
    dropUrlChoice("tab");
  };
  const problems = finance.state.connections.filter((c) => c.status === "error").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-page-title">{tModule("name")}</h1>
      </div>
      <SharedBanner view={instance} />
      <div className="flex self-start rounded-full border border-border bg-surface p-0.5" role="tablist">
        {(owner ? TABS : (["overview"] as Tab[])).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              "flex cursor-pointer items-center gap-1.5 glow rounded-full px-4 py-1.5 text-sm font-medium transition",
              tab === value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
            )}
          >
            {t(`tabs.${value}`)}
            {value === "connections" && problems > 0 && (
              <span className="min-w-4 rounded-full bg-danger px-1 text-center font-mono text-[11px] leading-4 font-bold tabular-nums text-danger-fg">{problems}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "overview" || !owner ? <Overview finance={finance} onGoToConnections={owner ? () => setTab("connections") : undefined} /> : <Connections finance={finance} providers={providers} />}
    </div>
  );
}
