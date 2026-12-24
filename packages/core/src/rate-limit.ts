/**
 * In-memory sliding-window rate limiter (ADR-014).
 *
 * Nexus runs as ONE web process, so a plain Map is enough: no Redis. The consequence is
 * that counters reset when the container restarts and are not shared if the web service
 * is ever scaled to several replicas (then this module must move to a shared store).
 *
 * "Sliding window log": for every key we remember the times of its recent hits and allow a
 * hit only while fewer than `max` of them are younger than `windowMs`. That is stricter and
 * fairer than a fixed window, which lets a burst of 2x max through at the window edge.
 * No `server-only` import on purpose: the Next proxy (middleware) uses this file too.
 */

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Upper bound on remembered keys, so a flood of made-up addresses cannot eat memory. */
  maxKeys?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Whole seconds until the next hit would be allowed (0 when allowed). Use for `Retry-After`. */
  retryAfterSec: number;
  remaining: number;
}

export interface RateLimiter {
  /** Counts one hit for `key` and says whether it is allowed. Denied hits are not counted. */
  hit(key: string, now?: number): RateLimitResult;
  /** Forgets everything (tests). */
  reset(): void;
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const { windowMs, max } = options;
  const maxKeys = options.maxKeys ?? 10_000;
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  function sweep(now: number) {
    // At most once per window: drop keys whose hits are all outside the window.
    if (now - lastSweep < windowMs && hits.size <= maxKeys) return;
    lastSweep = now;
    for (const [key, times] of hits) {
      if (times.length === 0 || now - times[times.length - 1]! >= windowMs) hits.delete(key);
    }
    // Still too many keys (a flood inside one window): forget the oldest-inserted ones.
    for (const key of hits.keys()) {
      if (hits.size <= maxKeys) break;
      hits.delete(key);
    }
  }

  return {
    hit(key, now = Date.now()) {
      sweep(now);
      const times = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
      if (times.length >= max) {
        hits.set(key, times);
        const retryAfterSec = Math.max(1, Math.ceil((times[0]! + windowMs - now) / 1000));
        return { allowed: false, retryAfterSec, remaining: 0 };
      }
      times.push(now);
      // Re-insert so the Map's insertion order approximates "least recently used".
      hits.delete(key);
      hits.set(key, times);
      return { allowed: true, retryAfterSec: 0, remaining: max - times.length };
    },
    reset() {
      hits.clear();
    },
  };
}

const registry = (globalThis as unknown as { __nexusLimiters?: Map<string, RateLimiter> }).__nexusLimiters ?? new Map<string, RateLimiter>();
(globalThis as unknown as { __nexusLimiters?: Map<string, RateLimiter> }).__nexusLimiters = registry;

/**
 * One shared limiter per name for the whole process (survives Next's module re-evaluation
 * between route bundles, because it hangs off globalThis).
 */
export function getLimiter(name: string, options: RateLimitOptions): RateLimiter {
  let limiter = registry.get(name);
  if (!limiter) {
    limiter = createRateLimiter(options);
    registry.set(name, limiter);
  }
  return limiter;
}

/** Named limits used across the app, so docs and code agree. */
export const LIMITS = {
  /** Every /api/v1 request, per client address. */
  api: { windowMs: 60_000, max: 600 },
  /** /api/v1 requests with neither a bearer token nor a session cookie: only the public routes answer those (ADR-023). */
  apiAnonymous: { windowMs: 60_000, max: 120 },
  /** Looking up and accepting invites (guessing invite tokens, creating accounts). */
  invite: { windowMs: 60_000, max: 10 },
  /** Exchanging a mobile sign-in code. */
  mobileToken: { windowMs: 60_000, max: 10 },
  /** In-app password sign-in (ADR-025), per client address. */
  mobileLogin: { windowMs: 60_000, max: 10 },
  /** In-app password sign-in, per e-mail address: slows guessing spread over many addresses. */
  mobileLoginEmail: { windowMs: 15 * 60_000, max: 20 },
  /** In-app second step (code or backup code), per client address. The challenge has its own 5-try budget. */
  mobileTwoFactor: { windowMs: 60_000, max: 10 },
  /** App asking for a Google-link hand-off (ADR-025), per client address. */
  mobileOauthHandoff: { windowMs: 60_000, max: 10 },
  /** Barcode scans, per client: an unknown one asks Open Food Facts, which allows 15 a minute. */
  barcodeLookup: { windowMs: 60_000, max: 12 },
  /** Sign-in / sign-up through better-auth, in seconds (its unit). */
  signIn: { window: 60, max: 8 },
} as const;
