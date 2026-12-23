import { Suspense, type ReactNode } from "react";
import { PageLoading } from "@/components/page-loading";
import { settleWithin, TIMED_OUT } from "./deadline";

/** How long a page may take before its loader is sent instead (see deferPage). */
export const PAGE_DEADLINE_MS = 200;

/**
 * Wraps a page so a slow one shows the page loader while a fast one is sent whole.
 *
 * Next.js sends the HTTP status with the first bytes. A loader sent right away (a loading.tsx
 * file) would fix the status at 200, so a page's redirect() or notFound() would turn into a
 * client-side redirect with status 200 (the mobile sign-in needs real redirects, and a missing
 * item must be a real 404). So the page gets PAGE_DEADLINE_MS to finish: in time, it is sent
 * whole with its true status; not in time, the loader goes out first and the page streams in.
 * The work started inside the deadline is reused, never run twice.
 *
 * Both outcomes render the same tree (a Suspense boundary around `Await`), so a silent refresh
 * (router.refresh() in a transition) keeps the page on screen while the new data loads instead
 * of flashing the loader. The page also leaves a hidden time stamp (`data-nx-at`): the time its
 * data was read, shown as "last updated" when the app is offline.
 */
export function deferPage<P>(page: (props: P) => ReactNode | Promise<ReactNode>, loader: ReactNode = <PageLoading />) {
  return async function DeferredPage(props: P): Promise<ReactNode> {
    const work = Promise.resolve()
      .then(() => page(props))
      .then((node) => (
        <>
          {node}
          <span hidden data-nx-at={Date.now()} />
        </>
      ));
    const early = await settleWithin(work, PAGE_DEADLINE_MS);
    // A failure in time (redirect, notFound, error) is thrown now, so it keeps its real status.
    if (early !== TIMED_OUT && !early.ok) throw early.error;
    return (
      <Suspense fallback={loader}>
        <Await promise={work} />
      </Suspense>
    );
  };
}

async function Await({ promise }: { promise: Promise<ReactNode> }) {
  return await promise;
}
