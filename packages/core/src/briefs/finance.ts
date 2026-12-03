import type { Database } from "@panel/db";
import { listConnections } from "../finance-store";
import { getFinanceSummary } from "../finance-summary";
import { emptyBrief, type Brief, type BriefContext } from "./types";

export async function financeBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  const connections = await listConnections(db, ctx.ownerId);
  // Amounts are private on the card: the client blurs them until tapped.
  if (connections.length === 0) return emptyBrief("finance", href, { status: "not_configured", reason: "not_connected", private: true });

  const summary = await getFinanceSummary(db, ctx.ownerId);
  const bank = summary.balances.find((g) => g.kind === "bank" && g.currency === "ILS") ?? summary.balances.find((g) => g.kind === "bank") ?? summary.balances[0];
  const hasCards = summary.balances.some((g) => g.kind === "card");
  const failed = connections.filter((c) => c.status === "error");
  const lastOk = connections.map((c) => c.lastSuccessAt).filter((v): v is string => !!v).sort().at(-1) ?? null;
  return emptyBrief("finance", href, {
    // Some data is still shown when a sync failed, so it is a warning unless every connection failed.
    status: failed.length === 0 ? "ok" : failed.length === connections.length ? "error" : "warning",
    reason: failed.length === 0 ? null : "sync_failed",
    figures: [
      { key: "balance", value: bank ? bank.total : null, unit: "money", currency: bank?.currency ?? "ILS" },
      // Card spending is what people mean by "spending"; bank expenses would double count the card bill.
      { key: "monthSpending", value: hasCards ? summary.month.cardSpending : summary.month.bankExpenses, unit: "money", currency: "ILS" },
    ],
    updatedAt: lastOk ?? summary.balancesAt,
    private: true,
  });
}
