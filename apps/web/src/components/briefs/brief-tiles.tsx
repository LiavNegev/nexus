import type { BriefTile } from "@panel/core/briefs/types";
import { getModule } from "@panel/core/modules";
import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ModuleIcon } from "@/components/module-icon";
import { cn } from "@/lib/cn";
import { BriefCard } from "./brief-card";

const MAIN_MODULES = new Set(["calendar", "tasks"]);

/** A small pill-shaped shortcut: icon, name and an optional number. Used for modules without a brief and for the status area. */
export function ShortcutChip({ href, icon, label, hint, children, className }: { href: string; icon: ReactNode; label: string; hint?: string; children?: ReactNode; className?: string }) {
  return (
    <Link href={href} title={hint} className={cn("glow card inline-flex h-10 max-w-full items-center gap-2 px-3 text-sm font-medium", className)}>
      <span aria-hidden className="shrink-0 text-muted">
        {icon}
      </span>
      <span className="truncate">{label}</span>
      {children}
    </Link>
  );
}

/**
 * The home page grid (12 columns from lg): the main cards (calendar 7, tasks 5) on top, then the
 * compact KPI cards (2 per row on a phone, 3-4 on a desktop), then a row of shortcuts. `extras`
 * are more shortcut chips (notifications, worker health) from the page.
 */
export async function BriefTiles({ tiles, extras }: { tiles: BriefTile[]; extras?: ReactNode }) {
  const t = await getTranslations();
  const key = (tile: BriefTile) => `${tile.module}:${tile.instanceId ?? "own"}`;
  const briefs = tiles.filter((tile) => tile.kind === "brief");
  const main = briefs.filter((tile) => MAIN_MODULES.has(tile.module));
  const kpis = briefs.filter((tile) => !MAIN_MODULES.has(tile.module));
  const links = tiles.filter((tile) => tile.kind !== "brief" && getModule(tile.module));
  const span = (tile: BriefTile) => {
    if (tile.sharedBy) return "lg:col-span-6";
    return tile.module === "calendar" ? "lg:col-span-7" : "lg:col-span-5";
  };

  return (
    <div className="flex flex-col gap-4">
      {main.length > 0 && (
        <section aria-label={t("briefs.heading")} className="grid gap-4 lg:grid-cols-12">
          {main.map((tile) => (
            <BriefCard key={key(tile)} tile={tile} className={span(tile)} />
          ))}
        </section>
      )}
      {kpis.length > 0 && (
        <section aria-label={t("dashboard.kpis")} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {kpis.map((tile) => (
            <BriefCard key={key(tile)} tile={tile} />
          ))}
        </section>
      )}
      <section aria-label={t("dashboard.shortcuts")} className="flex flex-wrap gap-2">
        {links.map((tile) => {
          const info = getModule(tile.module)!;
          const label = tile.title ?? t(`modules.${tile.module}.name`);
          return (
            <ShortcutChip key={key(tile)} href={tile.href} label={label} icon={<ModuleIcon name={info.icon} className="size-4" />}>
              {tile.sharedBy && <span className="truncate text-xs font-normal text-muted">{t("briefs.sharedBy", { name: tile.sharedBy.name })}</span>}
            </ShortcutChip>
          );
        })}
        {extras}
      </section>
    </div>
  );
}
