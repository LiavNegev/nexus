"use client";

import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useTransition } from "react";
import { LoadProblem } from "./page-loading";
import { Button } from "./ui";

/**
 * What an error.tsx shows when a page's server data failed to load: a short message and a retry.
 * Retry asks the server for the page again (router.refresh) and then re-renders it (reset), so it
 * recovers without a full reload when the cause was passing (a restart, a dropped connection).
 */
export function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("loading");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    // The digest matches the line in the server log, which holds the real cause.
    console.error("Page failed to load", error.digest ?? error);
  }, [error]);

  return (
    <div className="py-2">
      <LoadProblem
        title={t("errorTitle")}
        body={t("errorBody")}
        action={
          <Button type="button" variant="outline" className="h-9 px-3 text-sm" disabled={pending} onClick={() => startTransition(() => { router.refresh(); reset(); })}>
            <RotateCw aria-hidden className={pending ? "size-4 animate-spin" : "size-4"} />
            {t("retry")}
          </Button>
        }
      />
    </div>
  );
}
