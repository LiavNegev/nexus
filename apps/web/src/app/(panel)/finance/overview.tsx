"use client";

import type { AccountView, TransactionView } from "@panel/core/finance-store";
import { CreditCard, Landmark, LineChart } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card, Input } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { formatNumericDate, relativeTime } from "@/lib/format";
import { useDisplayPrefs } from "@/components/display-prefs";
import { CashFlowCard } from "./cash-flow";
import { Money, useMoney } from "@/lib/money";
import { NetWorthCard } from "./net-worth";
import { useTransactions, type Finance } from "./use-finance";

const KIND_ICON = { bank: Landmark, card: CreditCard, investment: LineChart } as const;

/** "•••• 1234": enough to recognize an account without showing the whole number. */
const maskNumber = (value: string) => (value.length > 4 ? `•••• ${value.slice(-4)}` : value);

export function Overview({ finance, onGoToConnections }: { finance: Finance; onGoToConnections?: () => void }) {
  const t = useTranslations("finance");
  const format = useFormatter();
  const now = useNow();
  const money = useMoney();
  const { accounts, cardMonths, bankMonths, bankDays, today, connections } = finance.state;
  const [accountId, setAccountId] = useRemembered("finance.account", "", ["", ...accounts.map((account) => account.id)]);
  const [search, setSearch] = useState("");

  // Reload the list when a sync finishes.
  const version = connections.map((c) => c.lastSuccessAt ?? "").join(",");
  const transactions = useTransactions({ accountId, search }, version, finance.instanceId);
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  if (connections.length === 0) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p>{t("empty")}</p>
        {onGoToConnections && <Button onClick={onGoToConnections}>{t("addFirst")}</Button>}
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <NetWorthCard version={version} instanceId={finance.instanceId} />
      <CashFlowCard months={bankMonths} days={bankDays} cardMonths={cardMonths} today={today} />

      <section className="mt-2">
        <h2 className="mb-3 text-lg font-semibold">{t("accounts")}</h2>
        {accounts.length === 0 ? (
          <Card className="text-muted">{t("noAccounts")}</Card>
        ) : (
          <Card className="divide-y divide-border p-0">
            {accounts.map((account) => (
              <AccountRow key={account.id} account={account} money={money} updated={account.balanceAt ? relativeTime(format, new Date(account.balanceAt), now) : null} />
            ))}
          </Card>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-lg font-semibold">{t("transactions")}</h2>
          <select
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            aria-label={t("account")}
            className="h-9 max-w-52 rounded-lg border border-border bg-surface px-2 text-sm"
          >
            <option value="">{t("allAccounts")}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.connectionLabel} {maskNumber(account.externalId)}
              </option>
            ))}
          </select>
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("search")} aria-label={t("search")} className="h-9 w-44" />
        </div>

        {transactions.items === null ? (
          <Card className="text-muted">{t("loading")}</Card>
        ) : transactions.items.length === 0 ? (
          <Card className="text-muted">{t("noTransactions")}</Card>
        ) : (
          <>
            <Card className="divide-y divide-border p-0">
              {transactions.items.map((txn) => (
                <TransactionRow key={txn.id} txn={txn} account={accountById.get(txn.accountId)} money={money} />
              ))}
            </Card>
            <div className="mt-3 flex items-center justify-between gap-3 text-sm text-muted">
              <span>{t("showing", { shown: transactions.items.length, total: transactions.total })}</span>
              {transactions.items.length < transactions.total && (
                <Button variant="outline" onClick={() => void transactions.loadMore()}>
                  {t("loadMore")}
                </Button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function AccountRow({ account, money, updated }: { account: AccountView; money: (amount: number, currency?: string) => string; updated: string | null }) {
  const t = useTranslations("finance");
  const Icon = KIND_ICON[account.kind];
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="rounded-lg bg-surface-2 p-2 text-muted">
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{account.connectionLabel}</div>
        <div className="text-xs text-muted">
          {t(`kind.${account.kind}`)} · <span dir="ltr">{maskNumber(account.externalId)}</span>
        </div>
      </div>
      <div className="text-end">
        <div className="font-semibold">
          <Money value={account.balance === null ? "–" : money(account.balance, account.currency)} />
        </div>
        {updated && (
          <div className="text-xs text-muted" suppressHydrationWarning>
            {updated}
          </div>
        )}
      </div>
    </div>
  );
}

function TransactionRow({ txn, account, money }: { txn: TransactionView; account: AccountView | undefined; money: (amount: number, currency?: string) => string }) {
  const t = useTranslations("finance");
  const signedMoney = useMoney("exact", { signed: true });
  const { dateFormat } = useDisplayPrefs();
  const day = formatNumericDate(new Date(txn.date), dateFormat, "short");
  const details = [
    account ? `${account.connectionLabel} ${maskNumber(account.externalId)}` : null,
    txn.installmentTotal ? t("installment", { number: txn.installmentNumber ?? 0, total: txn.installmentTotal }) : null,
    txn.originalCurrency && txn.originalAmount !== null ? money(Math.abs(txn.originalAmount), txn.originalCurrency) : null,
    txn.memo,
  ].filter(Boolean);
  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <div className="w-20 shrink-0 pt-0.5 font-mono text-xs text-muted tabular-nums">{day}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="font-medium" dir="auto">
            {txn.description}
          </span>
          {txn.pending && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">{t("pending")}</span>}
        </div>
        {details.length > 0 && <div className="truncate text-xs text-muted">{details.join(" · ")}</div>}
      </div>
      {/* Money in is marked with a plus sign and color; money out stays in the normal text color.
          The sign comes from Intl, which places it correctly in Hebrew too. */}
      <div className={cn("shrink-0 font-semibold", txn.amount > 0 && "text-success")}>
        <Money value={signedMoney(txn.amount, txn.currency)} />
      </div>
    </div>
  );
}
