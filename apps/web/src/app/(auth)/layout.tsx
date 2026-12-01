import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("app");
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="text-2xl font-bold">{t("name")}</div>
          <p className="mt-1 text-sm text-muted">{t("tagline")}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
