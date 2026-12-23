"use client";

import { APP_CATEGORIES, type AppCategory } from "@panel/core/apps/types";
import { ExternalLink, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { AppIconView } from "@/components/app-icon";
import { Card, Input } from "@/components/ui";
import { useRemembered } from "@/components/use-remembered";
import type { StoreApp, StoreOverview } from "@/lib/apps-api";
import { cn } from "@/lib/cn";
import { useAppUrl, useStore } from "./use-apps";

type Tab = "store" | "installed";
const TABS: Tab[] = ["store", "installed"];
const CATEGORIES: (AppCategory | "all")[] = ["all", ...APP_CATEGORIES];

export function AppStore({ initial }: { initial: StoreOverview }) {
  const t = useTranslations("apps");
  const { overview } = useStore(initial);
  const [tab, setTab] = useRemembered<Tab>("apps.tab", "store", TABS);
  const [category, setCategory] = useRemembered<AppCategory | "all">("apps.category", "all", CATEGORIES);
  const [query, setQuery] = useState("");
  const locale = useLocale() as "he" | "en";

  const installed = overview.apps.filter((app) => app.install);
  const suggested = overview.apps.filter((app) => app.suggestion);
  const needle = query.trim().toLowerCase();
  const visible = overview.apps.filter(
    (app) =>
      (category === "all" || app.category === category) &&
      (!needle || [app.name, app.tagline.he, app.tagline.en, app.description[locale]].some((text) => text.toLowerCase().includes(needle))),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="type-page-title">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      </div>

      <div role="tablist" className="flex w-fit gap-1 rounded-full border border-border bg-surface p-1">
        {TABS.map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "cursor-pointer glow rounded-full px-3 py-1.5 text-sm font-medium transition",
              tab === key ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text",
            )}
          >
            {key === "store" ? t("tabStore") : t("tabInstalled", { count: installed.length })}
          </button>
        ))}
      </div>

      {!overview.dockerOk && <p className="rounded-lg bg-warning-soft px-4 py-2.5 text-sm text-warning">{t("dockerDown")}</p>}

      {tab === "store" ? (
        <>
          {suggested.length > 0 && !needle && category === "all" && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                <Sparkles aria-hidden className="size-5 text-muted" />
                {t("suggested")}
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {suggested.map((app) => (
                  <Link key={app.id} href={`/apps/${app.id}`} className="block rounded-xl">
                    <Card className="glow flex h-full items-start gap-3 p-4 transition hover:bg-surface-2">
                      <AppIconView icon={{ kind: "icon", slug: app.icon }} size={40} />
                      <div className="min-w-0">
                        <div className="font-semibold">{app.name}</div>
                        <p className="mt-1 text-sm text-muted">{app.suggestion![locale]}</p>
                      </div>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search")} aria-label={t("search")} className="ps-9" />
              </div>
              <div className="flex flex-wrap gap-1">
                {CATEGORIES.map((key) => (
                  <button
                    key={key}
                    onClick={() => setCategory(key)}
                    aria-pressed={category === key}
                    className={cn(
                      "cursor-pointer rounded-full border px-3 py-1 text-sm transition",
                      category === key ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border text-muted hover:text-text",
                    )}
                  >
                    {t(`category.${key}`)}
                  </button>
                ))}
              </div>
            </div>
            {visible.length === 0 ? (
              <Card className="text-muted">{t("noMatches")}</Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visible.map((app) => (
                  <AppCard key={app.id} app={app} />
                ))}
              </div>
            )}
          </section>
        </>
      ) : installed.length === 0 ? (
        <Card className="text-muted">{t("noneInstalled")}</Card>
      ) : (
        <Card className="divide-y divide-border p-0">
          {installed.map((app) => (
            <InstalledRow key={app.id} app={app} />
          ))}
        </Card>
      )}
    </div>
  );
}

function AppCard({ app }: { app: StoreApp }) {
  const t = useTranslations("apps");
  const locale = useLocale() as "he" | "en";
  return (
    <Link href={`/apps/${app.id}`} className="block rounded-xl">
      <Card className="glow flex h-full flex-col gap-3 p-4 transition hover:bg-surface-2">
        <div className="flex items-center gap-3">
          <AppIconView icon={{ kind: "icon", slug: app.icon }} size={40} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{app.name}</div>
            <div className="truncate text-sm text-muted">{app.tagline[locale]}</div>
          </div>
        </div>
        <div className="mt-auto flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">{t(`category.${app.category}`)}</span>
          <StateBadge app={app} />
          {app.featured && app.state === "available" && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">{t("popular")}</span>}
        </div>
      </Card>
    </Link>
  );
}

export function StateBadge({ app }: { app: StoreApp }) {
  const t = useTranslations("apps");
  const job = app.job && (app.job.status === "queued" || app.job.status === "running") ? app.job : null;
  if (job) return <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">{t(`working.${job.action}`)}</span>;
  if (app.install) {
    const tone = app.install.status === "running" ? "bg-success-soft text-success" : app.install.status === "failed" ? "bg-danger-soft text-danger" : "bg-surface-2 text-muted";
    const status = <span className={cn("rounded-full px-2 py-0.5", tone)}>{t(`status.${app.install.status}`)}</span>;
    if (!app.updateAvailable) return status;
    return (
      <>
        {status}
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent-soft-fg">{t("updateAvailable")}</span>
      </>
    );
  }
  if (app.state === "running-elsewhere") return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">{t("runningElsewhere")}</span>;
  if (app.suggestion) return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-text">{t("recommended")}</span>;
  return null;
}

function InstalledRow({ app }: { app: StoreApp }) {
  const t = useTranslations("apps");
  const appUrl = useAppUrl();
  const port = app.install?.ports.web;
  const url = port !== undefined ? appUrl(port) : null;
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <AppIconView icon={{ kind: "icon", slug: app.icon }} size={32} />
      <Link href={`/apps/${app.id}`} className="min-w-0 flex-1 underline-offset-4 hover:underline">
        <div className="truncate font-medium">{app.name}</div>
        {port !== undefined && (
          <div className="text-xs text-muted" dir="ltr">
            :{port}
          </div>
        )}
      </Link>
      <StateBadge app={app} />
      {url && app.install?.status === "running" && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-sm font-medium text-text underline-offset-4 hover:underline">
          {t("open")}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      )}
    </div>
  );
}
