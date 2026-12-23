import { Suspense, type ReactNode } from "react";
import { settleWithin, TIMED_OUT } from "./deadline";

/**
 * How long a page may take before its skeleton is sent instead. This is also the "no skeleton
 * for loads under 200 ms" rule: a page that is ready in time never shows one.
 */
export const PAGE_DEADLINE_MS = 200;

/**
 * Wraps a page so that it shows [skeleton] only when it is slow (see lib/deadline.ts for why
 * this is not a loading.tsx). Ready within PAGE_DEADLINE_MS: the page is sent as it is, with its
 * real status (redirects, 404). Still busy: the skeleton goes out now and the page streams in
 * the moment it is ready; a redirect or 404 that comes that late is done in the browser.
 */
export function deferPage<P>(page: (props: P) => ReactNode | Promise<ReactNode>, skeleton: ReactNode) {
  return async function DeferredPage(props: P): Promise<ReactNode> {
    // Started once; the same work is either returned now or awaited behind the skeleton.
    const work = Promise.resolve().then(() => page(props));
    const early = await settleWithin(work, PAGE_DEADLINE_MS);
    if (early !== TIMED_OUT) {
      if (early.ok) return early.value;
      throw early.error; // redirect() / notFound() / a real error, with its proper status
    }
    return (
      <Suspense fallback={skeleton}>
        <Await promise={work} />
      </Suspense>
    );
  };
}

async function Await({ promise }: { promise: Promise<ReactNode> }) {
  return await promise;
}
