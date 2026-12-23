import { mobileIntentUrl, mobileRedirect, parseReturnParams } from "@panel/core/mobile-auth";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../../../skeleton";

// The URL holds a one-time code, so the browser must not send it on as a Referer.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false } };

/**
 * Last step of the Android sign-in (ADR-008). Chrome will not open an app from a server redirect
 * that follows a form POST, so the decision route lands here and the user taps a link, which is a
 * fresh gesture. Every link is built from validated values only (never echoed raw from the query).
 */
async function MobileReturnPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("mobileAuth");
  const params = parseReturnParams(await searchParams);
  if (!params) {
    return (
      <Card>
        <h1 className="mb-2 text-lg font-semibold">{t("invalidTitle")}</h1>
        <p role="alert" className="text-sm text-muted">
          {t("returnInvalid")}
        </p>
      </Card>
    );
  }
  const denied = params.error === "access_denied";
  return (
    <Card>
      <h1 className="mb-2 text-lg font-semibold">{denied ? t("returnDeniedTitle") : t("returnTitle")}</h1>
      <p className="text-sm">{denied ? t("returnDeniedBody") : t("returnBody")}</p>
      <a
        href={mobileIntentUrl(params)}
        className="glow btn-primary mt-5 inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-medium"
      >
        {t("returnButton")}
      </a>
      <p className="mt-3 text-xs text-muted">
        <a href={mobileRedirect(params)} className="underline">
          {t("returnFallback")}
        </a>
      </p>
    </Card>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(MobileReturnPage, <Skeleton />);
