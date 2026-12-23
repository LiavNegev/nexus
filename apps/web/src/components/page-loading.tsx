import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { PageLoaderMark } from "./nexus-mark";
import { ReloadButton } from "./reload-button";

/*
 * What a page shows while it has no data yet: the page loader (the N drawing and erasing in a
 * loop), shown by deferPage (lib/defer-page.tsx) only when the page is not ready within 200 ms;
 * the real page replaces it the moment it is ready.
 *
 * After 10 s the loader steps aside for "taking too long" and a reload button. That timer is pure
 * CSS (globals.css, "Loading states"), so it also runs before any script has loaded. A load that
 * fails outright is handled by the error.tsx files, not here. `data-nx-page-loader` tells the
 * startup splash that the page is still waiting for its data.
 */
export function PageLoading() {
  const t = useTranslations("loading");
  return (
    <div role="status" aria-live="polite" data-nx-page-loader="">
      <span className="sr-only">{t("label")}</span>
      <div aria-hidden className="nx-until-timeout grid min-h-[45vh] place-items-center">
        <PageLoaderMark />
      </div>
      <div className="nx-after-timeout">
        <LoadProblem title={t("slowTitle")} body={t("slowBody")} action={<ReloadButton label={t("retry")} />} />
      </div>
    </div>
  );
}

/** The "could not load" card shared by the timeout above and the error.tsx pages. */
export function LoadProblem({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <div role="alert" className="card flex max-w-xl items-start gap-3 p-4">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-danger" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-sm text-muted">{body}</p>
        </div>
        {action}
      </div>
    </div>
  );
}
