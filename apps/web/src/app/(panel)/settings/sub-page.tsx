import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

/** A page under Settings: the way back, its title, and what it is for. */
export async function SettingsSubPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  const t = await getTranslations("settings");
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/settings" className="flex items-center gap-1.5 self-start text-sm text-muted hover:text-text">
          <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
          {t("back")}
        </Link>
        <h1 className="type-page-title">{title}</h1>
        <p className="text-sm text-muted">{intro}</p>
      </div>
      {children}
    </div>
  );
}
