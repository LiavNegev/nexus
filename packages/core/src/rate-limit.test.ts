import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("rate limiter", () => {
  it("allows up to max hits per window, then says how long to wait", () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
    expect([0, 1, 2].map((i) => limiter.hit("a", 1000 + i).allowed)).toEqual([true, true, true]);
    const denied = limiter.hit("a", 5000);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSec).toBe(56); // oldest hit at 1000 leaves the window at 61000
  });

  it("slides: a hit is allowed again once the oldest one has left the window", () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 2 });
    limiter.hit("a", 0);
    limiter.hit("a", 5000);
    expect(limiter.hit("a", 9999).allowed).toBe(false);
    expect(limiter.hit("a", 10_000).allowed).toBe(true);
    expect(limiter.hit("a", 10_001).allowed).toBe(false);
  });

  it("keeps keys apart and does not count denied hits", () => {
    const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
    expect(limiter.hit("a", 0).allowed).toBe(true);
    expect(limiter.hit("b", 0).allowed).toBe(true);
    for (let i = 1; i < 50; i++) limiter.hit("a", i);
    expect(limiter.hit("a", 1000).allowed).toBe(true);
  });

  it("caps the number of remembered keys", () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, maxKeys: 5 });
    for (let i = 0; i < 20; i++) limiter.hit(`k${i}`, i);
    // The earliest keys were forgotten, so they are allowed again.
    expect(limiter.hit("k0", 100).allowed).toBe(true);
  });
});
