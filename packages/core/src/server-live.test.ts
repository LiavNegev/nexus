import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RawContainerStats } from "./docker";
import { containerReader, hostReader, LIVE_HISTORY_MS, LiveSampler, type LivePoint } from "./server-live";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("LiveSampler", () => {
  it("reads only while somebody watches, once for everybody, and starts fresh afterwards", async () => {
    let reads = 0;
    let readers = 0;
    const sampler = new LiveSampler(() => (readers++, async () => ({ cpu: ++reads, mem: 1 })));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads).toBe(0);

    const seen: LivePoint[] = [];
    const stopA = sampler.subscribe((point) => seen.push(point));
    const stopB = sampler.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(5000);
    // At 0 the baseline (not shown), then 0.75 s, 2.75 s and 4.75 s.
    expect(seen.map((p) => p.cpu)).toEqual([2, 3, 4]);
    expect(sampler.history()).toEqual(seen);
    stopA();
    stopA();
    await vi.advanceTimersByTimeAsync(2000);
    expect(reads).toBe(5);
    stopB();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads).toBe(5);

    sampler.subscribe(() => {});
    expect(readers).toBe(2);
    expect(sampler.history()).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(LIVE_HISTORY_MS);
    expect(sampler.history().every((p) => Date.now() - p.t <= LIVE_HISTORY_MS)).toBe(true);
  });

  it("a failed reading is a gap, not the end", async () => {
    let n = 0;
    const seen: LivePoint[] = [];
    new LiveSampler(() => async () => { if (++n === 2) throw new Error("x"); return { cpu: n, mem: n }; }).subscribe((p) => seen.push(p));
    await vi.advanceTimersByTimeAsync(3000);
    expect(seen.map((p) => p.cpu)).toEqual([null, 3]);
  });
});

it("containers use the scale of the history (100 = one core) and leave a gap while stopped", async () => {
  const stats = (cpuTotal: number, systemTotal: number): RawContainerStats => ({ cpuTotal, systemTotal, onlineCpus: 4, memUsed: 7, memLimit: 9, netRx: 0, netTx: 0 });
  const answers = [stats(100, 1000), stats(200, 1400), stats(0, 0), stats(10, 2000)];
  const read = containerReader("x", async () => answers.shift()!);
  expect(await read()).toEqual({ cpu: null, mem: 7 });
  expect(await read()).toEqual({ cpu: 100, mem: 7 });
  expect(await read()).toEqual({ cpu: null, mem: null });
  expect(await read()).toEqual({ cpu: null, mem: 7 });
});

it("the host is read from /proc", async () => {
  vi.useRealTimers();
  const read = hostReader();
  expect((await read()).mem).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  const { cpu } = await read();
  expect(cpu).toBeGreaterThanOrEqual(0);
  expect(cpu).toBeLessThanOrEqual(100);
});
