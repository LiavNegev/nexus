import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { BrandLockup } from "@/components/brand-lockup";
import { ClearSavedData } from "@/components/clear-saved-data";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("app");
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <ClearSavedData />
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLockup size="hero" />
          <p className="mt-3 text-sm text-muted">{t("tagline")}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
