import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "./ttl-cache";

describe("TtlCache", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reuses an answer until the TTL has passed", async () => {
    const cache = new TtlCache<number>(30_000);
    const load = vi.fn(async () => 1);
    await cache.get("a", load);
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_001);
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shares one load between concurrent reads", async () => {
    const cache = new TtlCache<number>(30_000);
    let release!: (n: number) => void;
    const load = vi.fn(() => new Promise<number>((resolve) => (release = resolve)));
    const reads = [cache.get("a", load), cache.get("a", load), cache.get("a", load)];
    release(7);
    expect(await Promise.all(reads)).toEqual([7, 7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    const cache = new TtlCache<number>(30_000);
    const load = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(2);
    await expect(cache.get("a", load)).rejects.toThrow("boom");
    expect(await cache.get("a", load)).toBe(2);
  });

  it("invalidates by prefix and drops a stale load that was in flight", async () => {
    const cache = new TtlCache<string>(30_000);
    await cache.get("u1:x", async () => "old");
    await cache.get("u2:x", async () => "other");
    cache.invalidate("u1:");
    expect(await cache.get("u1:x", async () => "new")).toBe("new");
    expect(await cache.get("u2:x", async () => "changed")).toBe("other");

    let release!: (s: string) => void;
    const slow = cache.get("u1:y", () => new Promise<string>((resolve) => (release = resolve)));
    cache.invalidate("u1:");
    release("stale");
    await slow;
    expect(await cache.get("u1:y", async () => "fresh")).toBe("fresh");
  });
});
