"use client";

import { ExternalLink, Lock, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The card every widget lives in: title, a link to the full module page, scrolling content. */
export function WidgetFrame({ title, href, children, className }: { title: string; href?: string; children: ReactNode; className?: string }) {
  const t = useTranslations("widgets");
  return (
    <section className={cn("flex h-full min-h-0 flex-col overflow-hidden card", className)}>
      <header className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1">
        <h3 className="min-w-0 truncate text-sm font-semibold">{title}</h3>
        {href && (
          <Link href={href} aria-label={`${t("open")}: ${title}`} title={t("open")} className="shrink-0 rounded p-1 text-muted hover:bg-surface-2 hover:text-text">
            <ExternalLink aria-hidden className="size-4" />
          </Link>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3 text-sm">{children}</div>
    </section>
  );
}

/** Neutral card for a block that has no data: no access, unavailable, unsupported. Never an error page. */
export function WidgetPlaceholder({ title, kind }: { title: string; kind: "noAccess" | "unavailable" | "unsupported" | "loading" }) {
  const t = useTranslations("widgets");
  const Icon = kind === "noAccess" ? Lock : TriangleAlert;
  return (
    <section className="flex h-full min-h-0 flex-col gap-1 overflow-hidden rounded-xl border border-dashed border-border bg-surface-2/50 p-3 text-sm text-muted">
      <h3 className="truncate font-semibold text-text">{title}</h3>
      {kind === "loading" ? (
        <p>{t("loading")}</p>
      ) : (
        <>
          <p className="flex items-center gap-1.5">
            <Icon aria-hidden className="size-4 shrink-0" />
            {t(kind)}
          </p>
          <p className="text-xs">{t(`${kind}Hint`)}</p>
        </>
      )}
    </section>
  );
}

/** `tone` colours the fill: live = something running now (orange), warning/danger = over a limit. */
export function ProgressBar({ value, className, tone = "default", label }: { value: number | null; className?: string; tone?: "default" | "live" | "warning" | "danger"; label?: string }) {
  const pct = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-surface-2", className)} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full", { default: "bg-muted", live: "bg-accent", warning: "bg-warning", danger: "bg-danger" }[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}
