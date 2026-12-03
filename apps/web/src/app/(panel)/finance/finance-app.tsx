"use client";

import type { ProviderDefinition } from "@panel/core/finance";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ShareButton } from "@/components/share-button";
import { SharedBanner } from "@/components/shared-banner";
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
  const [tab, setTab] = useState<Tab>(initialTab);
  const problems = finance.state.connections.filter((c) => c.status === "error").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{tModule("name")}</h1>
        {owner && <ShareButton module="finance" />}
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
