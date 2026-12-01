"use client";

import type { ProviderDefinition } from "@panel/core/finance";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { cn } from "@/lib/cn";
import type { FinanceState } from "@/lib/finance-api";
import { Connections } from "./connections";
import { Overview } from "./overview";
import { useFinance } from "./use-finance";

type Tab = "overview" | "connections";
const TABS: Tab[] = ["overview", "connections"];

export function FinanceApp({ initial, providers, initialTab }: { initial: FinanceState; providers: ProviderDefinition[]; initialTab: Tab }) {
  const t = useTranslations("finance");
  const tModule = useTranslations("modules.finance");
  const finance = useFinance(initial);
  const [tab, setTab] = useState<Tab>(initialTab);
  const problems = finance.state.connections.filter((c) => c.status === "error").length;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">{tModule("name")}</h1>
      <div className="flex self-start rounded-lg border border-border bg-surface p-0.5" role="tablist">
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              "flex cursor-pointer items-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-medium transition",
              tab === value ? "bg-accent-soft text-accent" : "text-muted hover:text-text",
            )}
          >
            {t(`tabs.${value}`)}
            {value === "connections" && problems > 0 && (
              <span className="min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-bold text-white">{problems}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "overview" ? <Overview finance={finance} onGoToConnections={() => setTab("connections")} /> : <Connections finance={finance} providers={providers} />}
    </div>
  );
}
