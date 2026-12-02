"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";

interface Entry {
  id: number;
  actor: { name: string; email: string } | null;
  action: string;
  target: string | null;
  meta: Record<string, string | number | boolean | null>;
  ip: string | null;
  at: string;
}

const PAGE = 50;

export function AuditTab() {
  const t = useTranslations("admin.audit");
  const format = useFormatter();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);

  /** Newest first; each next page asks for ids below the last one shown. */
  const load = useCallback(async (before?: number) => {
    try {
      const query = new URLSearchParams({ limit: String(PAGE) });
      if (before) query.set("before", String(before));
      const response = await fetch(`/api/v1/admin/audit?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { entries: Entry[] };
      setEntries((previous) => (before ? [...(previous ?? []), ...body.entries] : body.entries));
      setMore(body.entries.length === PAGE);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {t("error")}
        </p>
      )}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t("time")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("actor")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("action")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("target")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("ip")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(entries ?? []).map((entry) => (
              <tr key={entry.id}>
                <td className="px-4 py-2.5 whitespace-nowrap text-muted">{format.dateTime(new Date(entry.at), { dateStyle: "short", timeStyle: "medium" })}</td>
                <td className="px-4 py-2.5">{entry.actor?.name ?? "—"}</td>
                <td className="px-4 py-2.5">{t.has(`actions.${entry.action}`) ? t(`actions.${entry.action}`) : entry.action}</td>
                <td className="px-4 py-2.5 break-all text-muted" dir="ltr">
                  {entry.target ?? "—"}
                </td>
                <td className="px-4 py-2.5 text-muted" dir="ltr">
                  {entry.ip ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries?.length === 0 && <p className="px-4 py-3 text-muted">{t("empty")}</p>}
      </Card>
      {more && entries && (
        <Button variant="outline" className="self-center" onClick={() => void load(entries[entries.length - 1]!.id)}>
          {t("loadMore")}
        </Button>
      )}
    </div>
  );
}
