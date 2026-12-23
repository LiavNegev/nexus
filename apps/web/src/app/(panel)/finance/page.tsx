import { FINANCE_PROVIDERS } from "@panel/core/finance";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getFinanceState } from "@/lib/finance-api";
import { requireModulePage } from "@/lib/module-page";
import { FinanceApp } from "./finance-app";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("modules.finance.name") };
}

async function FinancePage({ searchParams }: { searchParams: Promise<{ tab?: string; instance?: string }> }) {
  const { tab, instance } = await searchParams;
  const { access, view } = await requireModulePage("finance", instance);
  return (
    <FinanceApp
      initial={await getFinanceState(access.ownerId)}
      // Provider definitions are passed down as plain data; the module they live in is server-only.
      providers={Object.values(FINANCE_PROVIDERS)}
      // Bank logins are the owner's: guests only get the overview.
      initialTab={tab === "connections" && view.access === "owner" ? "connections" : "overview"}
      instance={view}
    />
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(FinancePage, <Skeleton />);
