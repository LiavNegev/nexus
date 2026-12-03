"use client";

import { History } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import * as api from "@/lib/spaces-api";

/** Version history. Restoring saves the old layout as a NEW version, so nothing is ever lost. */
export function VersionsPanel({ spaceId, currentVersion, busy, onRestore }: { spaceId: string; currentVersion: number; busy: boolean; onRestore: (version: number) => void }) {
  const t = useTranslations("spaces.editor.versions");
  const locale = useLocale();
  const [versions, setVersions] = useState<{ version: number; createdAt: string }[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void api.listVersions(spaceId).then((reply) => !cancelled && setVersions(reply.ok ? reply.data.versions : []));
    return () => {
      cancelled = true;
    };
  }, [spaceId, currentVersion]);
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold"><History aria-hidden className="size-4" />{t("title")}</h2>
      <p className="text-xs text-muted">{t("restoreHint")}</p>
      {versions?.length === 0 && <p className="text-sm text-muted">{t("empty")}</p>}
      <ul className="flex max-h-64 flex-col gap-1 overflow-auto">
        {versions?.map((v) => (
          <li key={v.version} className="flex items-center justify-between gap-2 text-sm">
            <span>
              <span className="font-medium">{v.version}</span> <span className="text-muted">· {format.format(new Date(v.createdAt))}</span>
              {v.version === currentVersion && <span className="ms-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-soft-fg">{t("current")}</span>}
            </span>
            {v.version !== currentVersion && (
              <Button variant="outline" className="h-8 px-3" disabled={busy} onClick={() => onRestore(v.version)}>
                {busy ? t("restoring") : t("restore")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
