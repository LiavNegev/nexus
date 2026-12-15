/**
 * A small read cache with single-flight: concurrent reads of one key share one load, and a
 * finished answer is reused for `ttlMs`. Failures are never cached.
 *
 * In-process only, like rate-limit.ts: the panel runs one web process, so a Map is enough. With
 * more than one process each would keep its own copy and a write in one would not clear the
 * other (it would then show old data for up to `ttlMs`).
 */
export class TtlCache<T> {
  private readonly done = new Map<string, { value: T; expires: number }>();
  private readonly inflight = new Map<string, Promise<T>>();
  // Bumped by every invalidation. A load that started before one must not store its (maybe stale) answer.
  private generation = 0;

  constructor(private readonly ttlMs: number) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.done.get(key);
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
    const running = this.inflight.get(key);
    if (running) return running;
    const started = this.generation;
    const promise: Promise<T> = load()
      .then((value) => {
        if (started === this.generation) this.done.set(key, { value, expires: Date.now() + this.ttlMs });
        return value;
      })
      .finally(() => {
        // Not deleted when an invalidation (or a newer load) has already replaced this entry.
        if (this.inflight.get(key) === promise) this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }

  /** Forgets every key that starts with `prefix` (all keys when empty), including loads in flight. */
  invalidate(prefix = ""): void {
    this.generation++;
    for (const key of [...this.done.keys()]) if (key.startsWith(prefix)) this.done.delete(key);
    for (const key of [...this.inflight.keys()]) if (key.startsWith(prefix)) this.inflight.delete(key);
  }
}
