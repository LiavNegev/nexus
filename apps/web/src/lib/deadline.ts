/**
 * How long the session lookup may take before the page frame (language, theme, splash) is sent
 * without it. A healthy database answers in a few milliseconds, so this only matters when it is stuck.
 */
export const SESSION_DEADLINE_MS = 300;

export const TIMED_OUT = Symbol("timed out");

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * Waits for [promise] at most [ms] milliseconds. Returns its outcome (value or error) if it
 * settled in time, or TIMED_OUT if it is still running. The promise keeps running either way.
 *
 * Why this exists (loading states): Next.js sends a page's HTTP status with the first bytes.
 * A page that answers quickly is sent whole, so its redirect or 404 keeps a real status code
 * (the mobile sign-in relies on real redirects). Only a page that is still busy after the
 * deadline sends its loading screen first and streams the rest.
 */
export async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<Settled<T> | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  const outcome = promise.then(
    (value): Settled<T> => ({ ok: true, value }),
    (error: unknown): Settled<T> => ({ ok: false, error }),
  );
  try {
    return await Promise.race([outcome, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
