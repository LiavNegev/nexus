"use client";

import type { SharedByMe, SharedWithMe } from "@panel/core/sharing";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ModuleIcon } from "@/components/module-icon";
import { Button, Card } from "@/components/ui";
import { getModule } from "@panel/core/modules";

interface Overview {
  sharedWithMe: SharedWithMe[];
  sharedByMe: SharedByMe[];
}

const GROUPS = ["shopping", "calendar", "tasks", "smartHome"] as const;
type Group = (typeof GROUPS)[number];

// Someone else may share or revoke while this page is open.
const REFRESH_MS = 10_000;

export function SharedArea({ initial }: { initial: Overview }) {
  const t = useTranslations("shared");
  const tm = useTranslations("modules");
  const tp = useTranslations("sharing");
  const [data, setData] = useState(initial);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/sharing", { cache: "no-store" });
      if (response.ok) setData((await response.json()) as Overview);
    } catch {
      // keep what is on screen
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const change = async (share: SharedByMe, method: "PATCH" | "DELETE", body?: unknown) => {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/v1/instances/${share.instanceId}/shares/${share.shareId}`, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw new Error("failed");
    } catch {
      setError(true);
    }
    await reload();
    setBusy(false);
  };

  /** What a share is about: the calendar or list name, or the whole module. */
  const label = (share: { module: Group; itemKey: string | null; itemName: string | null }) =>
    share.itemKey === null ? t(`whole.${share.module}`) : (share.itemName ?? t("itemGone"));

  const revoke = (share: SharedByMe) => {
    if (window.confirm(t("revokeConfirm", { item: label(share), name: share.grantee.name }))) void change(share, "DELETE");
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-muted">{t("intro")}</p>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t("error")}
        </p>
      )}

      <section aria-labelledby="shared-with-me" className="flex flex-col gap-4">
        <h2 id="shared-with-me" className="text-lg font-semibold">
          {t("withMe")}
        </h2>
        {data.sharedWithMe.length === 0 && <p className="text-sm text-muted">{t("withMeEmpty")}</p>}
        {GROUPS.map((group) => {
          const items = data.sharedWithMe.filter((s) => s.module === group);
          if (items.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-muted">{t(`groups.${group}`)}</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((share) => (
                  <Link key={share.shareId} href={share.href} className="glow card flex flex-col gap-1.5 p-4 transition hover:border-muted">
                    <span className="flex items-center gap-2 font-semibold">
                      <ModuleIcon name={getModule(share.module)?.icon ?? "home"} className="size-4 text-muted" />
                      <span className="min-w-0 truncate">{label(share)}</span>
                    </span>
                    <span className="text-sm text-muted">{t("sharedBy", { owner: share.owner.name })}</span>
                    <span className="text-xs font-medium text-muted">{tp(share.permission === "edit" ? "permissionEdit" : "permissionView")}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </section>

      <section aria-labelledby="shared-by-me" className="flex flex-col gap-3">
        <h2 id="shared-by-me" className="text-lg font-semibold">
          {t("byMe")}
        </h2>
        {data.sharedByMe.length === 0 && <p className="text-sm text-muted">{t("byMeEmpty")}</p>}
        {data.sharedByMe.length > 0 && (
          <Card className="p-0">
            <ul className="divide-y divide-border">
              {data.sharedByMe.map((share) => (
                <li key={share.shareId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {label(share)} <span className="font-normal text-muted">· {tm(`${share.module}.name`)}</span>
                    </div>
                    <div className="truncate text-xs text-muted">
                      {t("for")} {share.grantee.name} (<span dir="ltr">{share.grantee.email}</span>)
                    </div>
                  </div>
                  <select
                    value={share.permission}
                    disabled={busy}
                    aria-label={t("permission", { name: share.grantee.name })}
                    onChange={(event) => void change(share, "PATCH", { permission: event.target.value })}
                    className="h-9 rounded-lg border border-border bg-surface px-2 text-sm"
                  >
                    <option value="view">{tp("view")}</option>
                    <option value="edit">{tp("edit")}</option>
                  </select>
                  <Button variant="ghost" className="h-9 text-danger" disabled={busy} onClick={() => revoke(share)}>
                    {t("revoke")}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
