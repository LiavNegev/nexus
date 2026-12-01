import { FINANCE_PROVIDERS } from "@panel/core/finance";
import type { Metadata } from "next";
import { getFinanceState } from "@/lib/finance-api";
import { requireUser } from "@/lib/session";
import { FinanceApp } from "./finance-app";

export const metadata: Metadata = { title: "Finance" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { tab } = await searchParams;
  return (
    <FinanceApp
      initial={await getFinanceState(user.id)}
      // Provider definitions are passed down as plain data; the module they live in is server-only.
      providers={Object.values(FINANCE_PROVIDERS)}
      initialTab={tab === "connections" ? "connections" : "overview"}
    />
  );
}
