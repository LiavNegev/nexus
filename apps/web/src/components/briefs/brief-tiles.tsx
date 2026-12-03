import type { BriefTile } from "@panel/core/briefs/types";
import { getModule } from "@panel/core/modules";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ModuleIcon } from "@/components/module-icon";
import { Card } from "@/components/ui";
import { BriefCard } from "./brief-card";

/**
 * The home page's module grid: a brief card per module (loads itself) or, for modules that opt
 * out (smart home, app store), the plain link card. The calendar keeps its wide card.
 */
export async function BriefTiles({ tiles }: { tiles: BriefTile[] }) {
  const t = await getTranslations();
  return (
    <section aria-label={t("briefs.heading")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((tile) => {
        const key = `${tile.module}:${tile.instanceId ?? "own"}`;
        const info = getModule(tile.module);
        if (tile.kind === "brief") return <BriefCard key={key} tile={tile} className={tile.module === "calendar" && !tile.sharedBy ? "sm:col-span-2 lg:col-span-3" : undefined} />;
        if (!info) return null;
        return (
          <Link key={key} href={tile.href} className="group rounded-xl">
            <Card className="glow h-full transition group-hover:border-muted">
              <span className="inline-block rounded-lg bg-surface-2 p-2.5 text-muted">
                <ModuleIcon name={info.icon} className="size-5" />
              </span>
              <h3 className="mt-4 font-semibold">{tile.title ?? t(`modules.${tile.module}.name`)}</h3>
              <p className="mt-1 text-sm text-muted">{tile.sharedBy ? t("briefs.sharedBy", { name: tile.sharedBy.name }) : t(`modules.${tile.module}.description`)}</p>
            </Card>
          </Link>
        );
      })}
    </section>
  );
}
